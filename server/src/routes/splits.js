const express = require("express");
const { z } = require("zod");
const pool = require("../db/pool");
const { requireAuth, requireKyc } = require("../middleware/auth");
const { runSplit } = require("../core/splitEngine");
const { executeSplit } = require("../services/splitService");
const { sendPendingPayouts } = require("../services/transferService");

const router = express.Router();
router.use(requireAuth);

const idSchema = z.string().uuid();

// Oldest confirmed salary of mine that has NOT been split yet (or null)
async function findUnsplitSalary(userId) {
  const r = await pool.query(
    `SELECT sp.id, sp.amount_kobo, sp.received_at
     FROM salary_payments sp
     LEFT JOIN split_executions e ON e.salary_payment_id = sp.id
     WHERE sp.user_id = $1 AND sp.status = 'confirmed' AND e.id IS NULL
     ORDER BY sp.received_at
     LIMIT 1`,
    [userId]
  );
  return r.rows[0] || null;
}

// ---- GET /api/splits/run-now: REVIEW before confirming (nothing moves here)
router.get("/run-now", async (req, res) => {
  const salary = await findUnsplitSalary(req.user.id);
  if (!salary) {
    return res.json({ available: false, message: "No unsplit salary available. Your salary is still awaited." });
  }

  const rules = await pool.query(
    `SELECT r.id, r.name, r.method, r.value, r.priority, r.created_at, COALESCE(w.name, b.name) AS destination_name
     FROM split_rules r
     LEFT JOIN wallets w ON w.id = r.wallet_id
     LEFT JOIN beneficiaries b ON b.id = r.beneficiary_id
     WHERE r.user_id = $1 AND r.status = 'active' AND r.deleted_at IS NULL`,
    [req.user.id]
  );
  const preview = runSplit(Number(salary.amount_kobo), rules.rows.map((r) => ({
    id: r.id, method: r.method, value: Number(r.value), priority: r.priority, createdAt: r.created_at,
  })));
  const byId = Object.fromEntries(rules.rows.map((r) => [r.id, r]));
  preview.allocations = preview.allocations.map((a) => ({
    ...a, ruleName: byId[a.ruleId].name, destinationName: byId[a.ruleId].destination_name,
  }));

  res.json({ available: true, salaryPaymentId: salary.id, receivedAt: salary.received_at, preview });
});

// ---- POST /api/splits/run-now: CONFIRM and split (KYC required)
router.post("/run-now", requireKyc, async (req, res) => {
  const salary = await findUnsplitSalary(req.user.id);
  if (!salary) {
    return res.status(409).json({ errors: ["No unsplit salary available. Nothing was moved."] });
  }
  const result = await executeSplit(salary.id, "manual");
  // Send the beneficiary payouts this split created (in the background; see transferService)
  sendPendingPayouts(req.user.id).catch((err) => console.error("Sending split payouts failed:", err.message));
  res.json(result);
});

// ---- GET /api/splits?page=1&limit=20: split history, newest first
router.get("/", async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const rows = await pool.query(
    `SELECT e.id, e.status, e.trigger, e.total_allocated_kobo, e.remaining_kobo, e.created_at,
            sp.amount_kobo AS salary_kobo,
            COALESCE(SUM(a.actual_kobo) FILTER (WHERE a.destination_type = 'wallet' AND a.status = 'success'), 0) AS to_wallets,
            COALESCE(SUM(a.actual_kobo) FILTER (WHERE a.destination_type = 'beneficiary' AND a.status = 'success'), 0) AS to_beneficiaries,
            COALESCE(SUM(a.actual_kobo) FILTER (WHERE a.status = 'pending'), 0) AS pending
     FROM split_executions e
     JOIN salary_payments sp ON sp.id = e.salary_payment_id
     LEFT JOIN split_allocations a ON a.execution_id = e.id
     WHERE e.user_id = $1
     GROUP BY e.id, sp.id
     ORDER BY e.created_at DESC
     LIMIT $2 OFFSET $3`,
    [req.user.id, limit, offset]
  );
  const total = await pool.query("SELECT COUNT(*) FROM split_executions WHERE user_id = $1", [req.user.id]);

  res.json({
    page, limit, total: Number(total.rows[0].count),
    items: rows.rows.map((r) => ({
      id: r.id,
      status: r.status,
      trigger: r.trigger,
      salaryKobo: Number(r.salary_kobo),
      toWalletsKobo: Number(r.to_wallets),
      toBeneficiariesKobo: Number(r.to_beneficiaries),   // confirmed transfers only
      pendingKobo: Number(r.pending),                    // not counted as successful (PRD FR-18)
      remainingKobo: Number(r.remaining_kobo),
      createdAt: r.created_at,
    })),
  });
});

// ---- GET /api/splits/:id: full breakdown of one split
router.get("/:id", async (req, res) => {
  if (!idSchema.safeParse(req.params.id).success) return res.status(404).json({ errors: ["Split not found."] });

  const exec = await pool.query(
    `SELECT e.*, sp.amount_kobo AS salary_kobo FROM split_executions e
     JOIN salary_payments sp ON sp.id = e.salary_payment_id
     WHERE e.id = $1 AND e.user_id = $2`,
    [req.params.id, req.user.id]
  );
  if (!exec.rows[0]) return res.status(404).json({ errors: ["Split not found."] });
  const e = exec.rows[0];

  const allocs = await pool.query(
    "SELECT * FROM split_allocations WHERE execution_id = $1 ORDER BY priority, created_at",
    [e.id]
  );

  res.json({
    id: e.id,
    status: e.status,
    trigger: e.trigger,
    salaryKobo: Number(e.salary_kobo),
    totalAllocatedKobo: Number(e.total_allocated_kobo),
    remainingKobo: Number(e.remaining_kobo),
    createdAt: e.created_at,
    // Snapshots: still correct even if the rule was edited or deleted later
    allocations: allocs.rows.map((a) => ({
      ruleName: a.rule_name,
      destinationType: a.destination_type,
      destinationName: a.destination_name,
      method: a.method,
      value: Number(a.value),
      priority: a.priority,
      requestedKobo: Number(a.requested_kobo),
      actualKobo: Number(a.actual_kobo),
      status: a.status,
      skipReason: a.skip_reason,
    })),
  });
});

module.exports = router;