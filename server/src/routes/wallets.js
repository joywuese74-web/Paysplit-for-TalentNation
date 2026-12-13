const express = require("express");
const { z } = require("zod");
const pool = require("../db/pool");
const { withTransaction } = require("../db/tx");
const { requireAuth } = require("../middleware/auth");
const { moveToSalary, WalletError } = require("../services/walletService");

const router = express.Router();
router.use(requireAuth);   // EVERY wallet door needs a logged-in user

const CATEGORIES = ["Savings", "Emergency", "Rent", "Bills", "Education", "Travel", "Investment", "Other"];

const walletSchema = z.object({
  name: z.string().trim().min(1, "Wallet name is required").max(60),
  category: z.enum(CATEGORIES, { message: "Choose a valid category" }),
  targetKobo: z.number().int("Target must be whole kobo").positive("Target must be more than 0").nullable().optional(),
  description: z.string().trim().max(200).nullable().optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Choose a valid colour").nullable().optional(),
});

const idSchema = z.string().uuid();
const listErrors = (e) => e.issues.map((i) => i.message);

// The database returns big numbers (BIGINT) as text, so turn them into numbers here
function toWallet(row) {
  const balanceKobo = Number(row.balance_kobo);
  const targetKobo = row.target_kobo === null ? null : Number(row.target_kobo);
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    description: row.description,
    accentColor: row.accent_color,
    balanceKobo,
    targetKobo,
    // Target progress is informational only: it never locks funds (PRD FR-10)
    progressPercent: targetKobo ? Math.min(100, Math.floor((balanceKobo * 100) / targetKobo)) : null,
    ruleId: row.rule_id,
    createdAt: row.created_at,
  };
}

// One query used by both "list" and "detail": balance = SUM of the wallet's ledger lines
const WALLET_SELECT = `
  SELECT w.id, w.name, w.category, w.description, w.target_kobo, w.accent_color, w.created_at,
         COALESCE(SUM(l.amount_kobo), 0) AS balance_kobo,
         r.id AS rule_id
  FROM wallets w
  JOIN ledger_accounts a ON a.wallet_id = w.id
  LEFT JOIN ledger_lines l ON l.account_id = a.id
  LEFT JOIN split_rules r ON r.wallet_id = w.id AND r.deleted_at IS NULL
  WHERE w.user_id = $1 AND w.archived_at IS NULL`;

// ---- POST /api/wallets: create a wallet AND its ledger account together
router.post("/", async (req, res) => {
  const parsed = walletSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  const { name, category, targetKobo = null, description = null, accentColor = null } = parsed.data;

  const walletId = await withTransaction(async (client) => {
    const w = await client.query(
      `INSERT INTO wallets (user_id, name, category, target_kobo, description, accent_color)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [req.user.id, name, category, targetKobo, description, accentColor]
    );
    await client.query(
      "INSERT INTO ledger_accounts (user_id, type, wallet_id) VALUES ($1, 'wallet', $2)",
      [req.user.id, w.rows[0].id]
    );
    await client.query(
      "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, 'wallet.create', 'wallet', $2)",
      [req.user.id, w.rows[0].id]
    );
    return w.rows[0].id;
  });

  const result = await pool.query(`${WALLET_SELECT} AND w.id = $2 GROUP BY w.id, r.id`, [req.user.id, walletId]);
  res.status(201).json(toWallet(result.rows[0]));
});

// ---- GET /api/wallets: list MY wallets
router.get("/", async (req, res) => {
  const result = await pool.query(
    `${WALLET_SELECT} GROUP BY w.id, r.id ORDER BY w.created_at`,
    [req.user.id]
  );
  res.json(result.rows.map(toWallet));
});

// ---- GET /api/wallets/:id: one of MY wallets
router.get("/:id", async (req, res) => {
  if (!idSchema.safeParse(req.params.id).success) return res.status(404).json({ errors: ["Wallet not found."] });

  const result = await pool.query(`${WALLET_SELECT} AND w.id = $2 GROUP BY w.id, r.id`, [req.user.id, req.params.id]);
  if (result.rows.length === 0) return res.status(404).json({ errors: ["Wallet not found."] });

  // The 3 totals on the wallet page, all worked out from the ledger and transfers (never stored)
  const totals = (await pool.query(
    `SELECT
       COALESCE(SUM(l.amount_kobo) FILTER (WHERE e.type = 'wallet_allocation'), 0) AS allocated,
       COALESCE(-SUM(l.amount_kobo) FILTER (WHERE e.type = 'wallet_to_salary'), 0) AS moved_back,
       (SELECT COALESCE(SUM(t.amount_kobo), 0) FROM transfers t
         WHERE t.wallet_id = $1 AND t.status = 'success') AS sent
     FROM ledger_accounts a
     JOIN ledger_lines l ON l.account_id = a.id
     JOIN ledger_entries e ON e.id = l.entry_id
     WHERE a.wallet_id = $1`,
    [req.params.id]
  )).rows[0];

  res.json({
    ...toWallet(result.rows[0]),
    totalAllocatedKobo: Number(totals.allocated),
    totalMovedBackKobo: Number(totals.moved_back),
    totalSentKobo: Number(totals.sent),
  });
});

// ---- PUT /api/wallets/:id: edit one of MY wallets
router.put("/:id", async (req, res) => {
  if (!idSchema.safeParse(req.params.id).success) return res.status(404).json({ errors: ["Wallet not found."] });
  const parsed = walletSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  const { name, category, targetKobo = null, description = null } = parsed.data;
  // Keep the old colour if the form didn't send one
  const { accentColor } = parsed.data;

  const updated = await pool.query(
    `UPDATE wallets SET name = $3, category = $4, target_kobo = $5, description = $6,
            accent_color = CASE WHEN $7::boolean THEN $8 ELSE accent_color END
     WHERE id = $1 AND user_id = $2 AND archived_at IS NULL RETURNING id`,
    [req.params.id, req.user.id, name, category, targetKobo, description, accentColor !== undefined, accentColor ?? null]
  );
  if (updated.rows.length === 0) return res.status(404).json({ errors: ["Wallet not found."] });

  await pool.query(
    "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, 'wallet.update', 'wallet', $2)",
    [req.user.id, req.params.id]
  );
  const result = await pool.query(`${WALLET_SELECT} AND w.id = $2 GROUP BY w.id, r.id`, [req.user.id, req.params.id]);
  res.json(toWallet(result.rows[0]));
});

// POST /api/wallets/:id/move  { amountKobo, requestId }: move money back to the salary account (FR-11)
const moveSchema = z.object({
  amountKobo: z.number().int("Amount must be whole kobo").positive("Amount must be more than 0"),
  requestId: z.string().uuid(),   // made once by the browser on the confirm step
});

router.post("/:id/move", async (req, res, next) => {
  try {
    if (!idSchema.safeParse(req.params.id).success) return res.status(404).json({ errors: ["Wallet not found."] });
    const parsed = moveSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
    res.json(await moveToSalary(req.user, req.params.id, parsed.data));
  } catch (err) {
    if (err instanceof WalletError) return res.status(err.status).json({ errors: [err.message] });
    next(err);
  }
});

// ---- DELETE /api/wallets/:id: remove one of MY wallets (PRD FR-09, 9.3)
// - only an EMPTY wallet with no transfer still in progress can be removed (money is never lost)
// - its split rule is deleted too, so no future salary goes to it
// - the wallet is ARCHIVED, not erased: all its past transactions stay in the history
router.delete("/:id", async (req, res, next) => {
  if (!idSchema.safeParse(req.params.id).success) return res.status(404).json({ errors: ["Wallet not found."] });
  try {
    const problem = await withTransaction(async (client) => {
      const wallet = (await client.query(
        "SELECT id, name FROM wallets WHERE id = $1 AND user_id = $2 AND archived_at IS NULL FOR UPDATE",
        [req.params.id, req.user.id]
      )).rows[0];
      if (!wallet) return { status: 404, message: "Wallet not found." };

      const balance = Number((await client.query(
        `SELECT COALESCE(SUM(l.amount_kobo), 0) AS kobo
         FROM ledger_accounts a LEFT JOIN ledger_lines l ON l.account_id = a.id WHERE a.wallet_id = $1`,
        [wallet.id]
      )).rows[0].kobo);
      if (balance !== 0) {
        return { status: 409, message: "This wallet still has money in it. Move it to your salary account or send it out first, then remove the wallet." };
      }
      const inProgress = (await client.query(
        "SELECT 1 FROM transfers WHERE wallet_id = $1 AND status IN ('pending', 'awaiting_otp', 'retrying') LIMIT 1",
        [wallet.id]
      )).rows.length > 0;
      if (inProgress) return { status: 409, message: "A transfer from this wallet is still in progress. Try again when it has finished." };

      await client.query(
        "UPDATE split_rules SET deleted_at = now(), status = 'paused' WHERE wallet_id = $1 AND deleted_at IS NULL",
        [wallet.id]
      );
      await client.query("UPDATE wallets SET archived_at = now() WHERE id = $1", [wallet.id]);
      await client.query(
        "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, 'wallet.remove', 'wallet', $2)",
        [req.user.id, wallet.id]
      );
      return null;
    });
    if (problem) return res.status(problem.status).json({ errors: [problem.message] });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
