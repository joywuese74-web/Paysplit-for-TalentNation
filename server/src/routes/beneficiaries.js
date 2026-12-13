const express = require("express");
const { z } = require("zod");
const pool = require("../db/pool");
const { withTransaction } = require("../db/tx");
const { nextExpectedDate } = require("../core/dates");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
router.use(requireAuth);   // every door needs a logged-in user

const CATEGORIES = ["Family", "Personal", "Rent", "Utilities", "Education", "Bills", "Other"];

const beneficiarySchema = z.object({
  name: z.string().trim().min(1, "Beneficiary name is required").max(60),
  category: z.enum(CATEGORIES, { message: "Choose a valid category" }),
  bankCode: z.string().trim().regex(/^\d{3,6}$/, "Choose a valid bank"),
  bankName: z.string().trim().min(1, "Bank name is required"),
  accountNumber: z.string().trim().regex(/^\d{10}$/, "Account number must be exactly 10 digits"),
  accountName: z.string().trim().max(100).nullable().optional(),
  narration: z.string().trim().max(100).nullable().optional(),
});

const idSchema = z.string().uuid();
const listErrors = (e) => e.issues.map((i) => i.message);

// Hide all but the last 4 digits: 0123456789 becomes ******6789
const mask = (accountNumber) => "******" + accountNumber.slice(-4);

// payday = the user's expected salary day, used for "Next split" when the rule is active
function toBeneficiary(row, payday) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    bankCode: row.bank_code,
    bankName: row.bank_name,
    accountNumberMasked: mask(row.account_number),
    accountName: row.account_name,
    narration: row.narration,
    ruleId: row.rule_id,
    rule: row.rule_id
      ? { id: row.rule_id, name: row.rule_name, method: row.rule_method, value: Number(row.rule_value), status: row.rule_status }
      : null,
    nextSplitDate: row.rule_status === "active" ? nextExpectedDate(payday) : null,
    totalSentKobo: Number(row.total_sent_kobo),
    lastPaidAt: row.last_paid_at,
    createdAt: row.created_at,
  };
}

const BENEFICIARY_SELECT = `
  SELECT b.*, r.id AS rule_id, r.name AS rule_name, r.method AS rule_method, r.value AS rule_value, r.status AS rule_status,
         (SELECT COALESCE(SUM(t.amount_kobo), 0) FROM transfers t WHERE t.beneficiary_id = b.id AND t.status = 'success') AS total_sent_kobo,
         (SELECT MAX(t.updated_at) FROM transfers t WHERE t.beneficiary_id = b.id AND t.status = 'success') AS last_paid_at
  FROM beneficiaries b
  LEFT JOIN split_rules r ON r.beneficiary_id = b.id AND r.deleted_at IS NULL
  WHERE b.user_id = $1 AND b.archived_at IS NULL`;

// ---- POST /api/beneficiaries: save a beneficiary (this does NOT send any money)
router.post("/", async (req, res) => {
  const parsed = beneficiarySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  const b = parsed.data;

  const inserted = await pool.query(
    `INSERT INTO beneficiaries (user_id, name, category, bank_code, bank_name, account_number, account_name, narration)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [req.user.id, b.name, b.category, b.bankCode, b.bankName, b.accountNumber, b.accountName ?? null, b.narration ?? null]
  );
  const id = inserted.rows[0].id;

  await pool.query(
    "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, 'beneficiary.create', 'beneficiary', $2)",
    [req.user.id, id]
  );
  const result = await pool.query(`${BENEFICIARY_SELECT} AND b.id = $2`, [req.user.id, id]);
  res.status(201).json(toBeneficiary(result.rows[0], req.user.expected_salary_day));
});

// ---- GET /api/beneficiaries: list MY beneficiaries
router.get("/", async (req, res) => {
  const result = await pool.query(`${BENEFICIARY_SELECT} ORDER BY b.created_at`, [req.user.id]);
  res.json(result.rows.map((row) => toBeneficiary(row, req.user.expected_salary_day)));
});

// ---- GET /api/beneficiaries/:id: one of MY beneficiaries
router.get("/:id", async (req, res) => {
  if (!idSchema.safeParse(req.params.id).success) return res.status(404).json({ errors: ["Beneficiary not found."] });
  const result = await pool.query(`${BENEFICIARY_SELECT} AND b.id = $2`, [req.user.id, req.params.id]);
  if (result.rows.length === 0) return res.status(404).json({ errors: ["Beneficiary not found."] });
  res.json(toBeneficiary(result.rows[0], req.user.expected_salary_day));
});

// ---- GET /api/beneficiaries/:id/account-number: the full number, only when the owner taps "Show"
// (lists always show it masked; each reveal is written to the audit log)
router.get("/:id/account-number", async (req, res) => {
  if (!idSchema.safeParse(req.params.id).success) return res.status(404).json({ errors: ["Beneficiary not found."] });
  const result = await pool.query(
    "SELECT account_number FROM beneficiaries WHERE id = $1 AND user_id = $2 AND archived_at IS NULL",
    [req.params.id, req.user.id]
  );
  if (result.rows.length === 0) return res.status(404).json({ errors: ["Beneficiary not found."] });
  await pool.query(
    "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, 'beneficiary.reveal', 'beneficiary', $2)",
    [req.user.id, req.params.id]
  );
  res.json({ accountNumber: result.rows[0].account_number });
});

// ---- PUT /api/beneficiaries/:id: edit one of MY beneficiaries
router.put("/:id", async (req, res) => {
  if (!idSchema.safeParse(req.params.id).success) return res.status(404).json({ errors: ["Beneficiary not found."] });
  const parsed = beneficiarySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  const b = parsed.data;

  const updated = await pool.query(
    `UPDATE beneficiaries
     SET name = $3, category = $4, bank_code = $5, bank_name = $6, account_number = $7, account_name = $8, narration = $9
     WHERE id = $1 AND user_id = $2 AND archived_at IS NULL RETURNING id`,
    [req.params.id, req.user.id, b.name, b.category, b.bankCode, b.bankName, b.accountNumber, b.accountName ?? null, b.narration ?? null]
  );
  if (updated.rows.length === 0) return res.status(404).json({ errors: ["Beneficiary not found."] });

  await pool.query(
    "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, 'beneficiary.update', 'beneficiary', $2)",
    [req.user.id, req.params.id]
  );
  const result = await pool.query(`${BENEFICIARY_SELECT} AND b.id = $2`, [req.user.id, req.params.id]);
  res.json(toBeneficiary(result.rows[0], req.user.expected_salary_day));
});

// ---- DELETE /api/beneficiaries/:id: remove one of MY beneficiaries (PRD FR-12, 9.3)
// - not while a transfer to them is still in progress
// - their split rule is deleted too, so no future salary is sent to them
// - the beneficiary is ARCHIVED, not erased: all past transfers stay in the history
router.delete("/:id", async (req, res, next) => {
  if (!idSchema.safeParse(req.params.id).success) return res.status(404).json({ errors: ["Beneficiary not found."] });
  try {
    const problem = await withTransaction(async (client) => {
      const b = (await client.query(
        "SELECT id FROM beneficiaries WHERE id = $1 AND user_id = $2 AND archived_at IS NULL FOR UPDATE",
        [req.params.id, req.user.id]
      )).rows[0];
      if (!b) return { status: 404, message: "Beneficiary not found." };

      const inProgress = (await client.query(
        "SELECT 1 FROM transfers WHERE beneficiary_id = $1 AND status IN ('pending', 'awaiting_otp', 'retrying') LIMIT 1",
        [b.id]
      )).rows.length > 0;
      if (inProgress) return { status: 409, message: "A transfer to this beneficiary is still in progress. Try again when it has finished." };

      await client.query(
        "UPDATE split_rules SET deleted_at = now(), status = 'paused' WHERE beneficiary_id = $1 AND deleted_at IS NULL",
        [b.id]
      );
      await client.query("UPDATE beneficiaries SET archived_at = now() WHERE id = $1", [b.id]);
      await client.query(
        "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, 'beneficiary.remove', 'beneficiary', $2)",
        [req.user.id, b.id]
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
