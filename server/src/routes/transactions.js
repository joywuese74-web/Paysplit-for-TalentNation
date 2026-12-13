const express = require("express");
const { z } = require("zod");
const pool = require("../db/pool");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
router.use(requireAuth);

const TYPES = ["salary_in", "wallet_allocation", "beneficiary_transfer", "wallet_to_salary", "reversal"];

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  type: z.enum(TYPES).optional(),
  status: z.enum(["success", "pending", "awaiting_otp", "failed", "retrying"]).optional(),
  walletId: z.string().uuid().optional(),
  beneficiaryId: z.string().uuid().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),   // YYYY-MM-DD
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  search: z.string().trim().max(60).optional(),
});

// A friendly name for each side of a movement
function label(type, walletName) {
  if (type === "salary") return "Salary account";
  if (type === "wallet") return walletName;
  if (type === "external_in") return "Incoming salary";
  if (type === "external_out") return "Beneficiary bank account";
  return type;
}

// in = money arrived, out = money left PaySplit, move = between my own accounts
const DIRECTION = {
  salary_in: "in", beneficiary_transfer: "out", wallet_allocation: "move", wallet_to_salary: "move", reversal: "in",
};

// The category pill: the wallet's or beneficiary's category, or "Salary"
function categoryOf(r) {
  if (r.type === "salary_in") return "Salary";
  if (r.type === "beneficiary_transfer" || r.type === "reversal") return r.beneficiary_category || "Transfer";
  if (r.type === "wallet_allocation") return r.to_category || "Wallet";
  if (r.type === "wallet_to_salary") return r.from_category || "Wallet";
  return "Other";
}

// GET /api/transactions: every movement that touches one of MY ledger accounts
router.get("/", async (req, res) => {
  const parsed = querySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues.map((i) => i.message) });
  const q = parsed.data;

  // Build the WHERE clause piece by piece, always with $placeholders (never pasted text).
  // Every "?" in a piece becomes the SAME numbered placeholder for that value.
  const params = [req.user.id];
  const where = ["(fa.user_id = $1 OR ta.user_id = $1)"];
  const add = (sql, value) => { params.push(value); where.push(sql.replaceAll("?", `$${params.length}`)); };

  if (q.type) add("e.type = ?", q.type);
  if (q.status) add("COALESCE(t.status, 'success') = ?", q.status);
  if (q.walletId) add("(fa.wallet_id = ? OR ta.wallet_id = ?)", q.walletId);
  // A beneficiary's payouts, and any money returned when one of them failed (reversal:<transfer id>)
  if (q.beneficiaryId) {
    add("(t.beneficiary_id = ? OR e.reference IN (SELECT 'reversal:' || r.id FROM transfers r WHERE r.beneficiary_id = ?))", q.beneficiaryId);
  }
  if (q.from) add("e.created_at >= (?::date AT TIME ZONE 'Africa/Lagos')", q.from);
  if (q.to) add("e.created_at < ((?::date + 1) AT TIME ZONE 'Africa/Lagos')", q.to);
  if (q.search) add("(e.description ILIKE ? OR e.reference ILIKE ?)", `%${q.search}%`);

  // Each of our entries has exactly 2 lines: one negative ("from") and one positive ("to")
  const FROM = `
    FROM ledger_entries e
    JOIN ledger_lines lf ON lf.entry_id = e.id AND lf.amount_kobo < 0
    JOIN ledger_lines lt ON lt.entry_id = e.id AND lt.amount_kobo > 0
    JOIN ledger_accounts fa ON fa.id = lf.account_id
    JOIN ledger_accounts ta ON ta.id = lt.account_id
    LEFT JOIN wallets fw ON fw.id = fa.wallet_id
    LEFT JOIN wallets tw ON tw.id = ta.wallet_id
    -- a beneficiary payout's real status lives on its transfer (payout:X:Y <-> transfer:X:Y)
    LEFT JOIN transfers t ON t.idempotency_key = replace(e.reference, 'payout:', 'transfer:')
    LEFT JOIN beneficiaries bn ON bn.id = t.beneficiary_id
    WHERE ${where.join(" AND ")}`;

  const total = await pool.query(`SELECT COUNT(*) ${FROM}`, params);
  const rows = await pool.query(
    `SELECT e.id, e.reference, e.type, e.description, e.created_at, lt.amount_kobo,
            fa.type AS from_type, fw.name AS from_wallet, ta.type AS to_type, tw.name AS to_wallet,
            fw.category AS from_category, tw.category AS to_category,
            bn.name AS beneficiary_name, bn.category AS beneficiary_category, bn.bank_name, bn.account_number,
            t.failure_reason, t.narration, t.source AS transfer_source,
            COALESCE(t.status, 'success') AS status
     ${FROM}
     ORDER BY e.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, q.limit, (q.page - 1) * q.limit]
  );

  res.json({
    page: q.page,
    limit: q.limit,
    total: Number(total.rows[0].count),
    items: rows.rows.map((r) => ({
      id: r.id,
      reference: r.reference,
      type: r.type,
      description: r.description,
      amountKobo: Number(r.amount_kobo),
      from: label(r.from_type, r.from_wallet),
      to: label(r.to_type, r.to_wallet),
      status: r.status,
      createdAt: r.created_at,
      // Figma extras: a short reference, a category pill and which way the money went
      displayRef: `PAY-${r.id.slice(0, 8).toUpperCase()}`,
      category: categoryOf(r),
      direction: DIRECTION[r.type],
      beneficiary: r.beneficiary_name
        ? { name: r.beneficiary_name, bankName: r.bank_name, accountNumberMasked: "******" + r.account_number.slice(-4) }
        : null,
      narration: r.narration,
      failureReason: r.failure_reason,
    })),
  });
});

module.exports = router;
