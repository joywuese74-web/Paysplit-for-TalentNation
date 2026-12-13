const express = require("express");
const { z } = require("zod");
const pool = require("../db/pool");
const { requireAuth, requireKyc } = require("../middleware/auth");
const { runSplit } = require("../core/splitEngine");

const router = express.Router();
router.use(requireAuth);   // every door needs a logged-in user

const ruleSchema = z.object({
  name: z.string().trim().min(1, "Rule name is required").max(60),
  destinationType: z.enum(["wallet", "beneficiary"], { message: "Destination must be a wallet or a beneficiary" }),
  destinationId: z.string().uuid("Choose a destination"),
  method: z.enum(["fixed", "percent"], { message: "Method must be fixed or percent" }),
  // fixed: kobo; percent: basis points (20% = 2000)
  value: z.number().int("Value must be a whole number").positive("Value must be more than 0"),
  priority: z.number().int().min(1, "Priority is 1 to 10").max(10, "Priority is 1 to 10"),
}).refine((r) => r.method !== "percent" || r.value <= 10000, {
  message: "A percentage cannot be more than 100%",
});

// For editing: everything except the destination (a rule always belongs to one destination)
const editSchema = z.object({
  name: z.string().trim().min(1).max(60),
  method: z.enum(["fixed", "percent"]),
  value: z.number().int().positive(),
  priority: z.number().int().min(1).max(10),
}).refine((r) => r.method !== "percent" || r.value <= 10000, {
  message: "A percentage cannot be more than 100%",
});

const idSchema = z.string().uuid();
const listErrors = (e) => e.issues.map((i) => i.message);

const RULE_SELECT = `
  SELECT r.*,
         CASE WHEN r.wallet_id IS NOT NULL THEN 'wallet' ELSE 'beneficiary' END AS destination_type,
         COALESCE(w.name, b.name) AS destination_name
  FROM split_rules r
  LEFT JOIN wallets w ON w.id = r.wallet_id
  LEFT JOIN beneficiaries b ON b.id = r.beneficiary_id
  WHERE r.user_id = $1 AND r.deleted_at IS NULL`;

function toRule(row) {
  return {
    id: row.id,
    name: row.name,
    destinationType: row.destination_type,
    destinationId: row.wallet_id || row.beneficiary_id,
    destinationName: row.destination_name,
    method: row.method,
    value: Number(row.value),
    priority: row.priority,
    status: row.status,
    createdAt: row.created_at,
  };
}

async function audit(actorId, action, ruleId) {
  await pool.query(
    "INSERT INTO audit_logs (actor_id, action, target_type, target_id) VALUES ($1, $2, 'rule', $3)",
    [actorId, action, ruleId]
  );
}

async function findMyRule(userId, ruleId) {
  if (!idSchema.safeParse(ruleId).success) return null;
  const result = await pool.query(`${RULE_SELECT} AND r.id = $2`, [userId, ruleId]);
  return result.rows[0] || null;
}

// ---- GET /api/rules/preview?salaryKobo=20000000: "what would my ACTIVE rules do with this salary?"
// (must come BEFORE "/:id", or Express would treat "preview" as an id)
router.get("/preview", async (req, res) => {
  const parsed = z.coerce.number().int().positive().safeParse(req.query.salaryKobo);
  if (!parsed.success) return res.status(400).json({ errors: ["salaryKobo must be a positive whole number"] });

  const result = await pool.query(
    `${RULE_SELECT} AND r.status = 'active' ORDER BY r.priority, r.created_at`,
    [req.user.id]
  );
  const rules = result.rows.map(toRule);

  const split = runSplit(parsed.data, rules.map((r) => ({
    id: r.id, method: r.method, value: r.value, priority: r.priority, createdAt: r.createdAt,
  })));

  // Add names so the screen can show "Rent: ₦80,000"
  const byId = Object.fromEntries(rules.map((r) => [r.id, r]));
  split.allocations = split.allocations.map((a) => ({
    ...a,
    ruleName: byId[a.ruleId].name,
    destinationName: byId[a.ruleId].destinationName,
    destinationType: byId[a.ruleId].destinationType,
  }));
  res.json(split);
});

// ---- POST /api/rules: create a rule (always starts as a DRAFT)
router.post("/", async (req, res) => {
  const parsed = ruleSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  const r = parsed.data;

  // The destination must exist, be MINE, and not be removed
  const table = r.destinationType === "wallet" ? "wallets" : "beneficiaries";
  const dest = await pool.query(
    `SELECT id FROM ${table} WHERE id = $1 AND user_id = $2 AND archived_at IS NULL`,
    [r.destinationId, req.user.id]
  );
  if (dest.rows.length === 0) return res.status(404).json({ errors: ["Destination not found."] });

  try {
    const inserted = await pool.query(
      `INSERT INTO split_rules (user_id, name, wallet_id, beneficiary_id, method, value, priority, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft') RETURNING id`,
      [
        req.user.id, r.name,
        r.destinationType === "wallet" ? r.destinationId : null,
        r.destinationType === "beneficiary" ? r.destinationId : null,
        r.method, r.value, r.priority,
      ]
    );
    await audit(req.user.id, "rule.create", inserted.rows[0].id);
    const rule = await findMyRule(req.user.id, inserted.rows[0].id);
    res.status(201).json(toRule(rule));
  } catch (err) {
    // 23505 = "unique violation": the one-rule-per-destination index said NO
    if (err.code === "23505") {
      const column = r.destinationType === "wallet" ? "wallet_id" : "beneficiary_id";
      const existing = await pool.query(
        `SELECT id FROM split_rules WHERE ${column} = $1 AND deleted_at IS NULL`, [r.destinationId]
      );
      return res.status(409).json({
        errors: ["This destination already has a rule. Edit the existing rule instead."],
        existingRuleId: existing.rows[0]?.id,
      });
    }
    throw err;
  }
});

// ---- GET /api/rules (optional ?status=active|paused|draft)
router.get("/", async (req, res) => {
  const status = req.query.status;
  if (status && !["active", "paused", "draft"].includes(status)) {
    return res.status(400).json({ errors: ["Unknown status filter"] });
  }
  const result = status
    ? await pool.query(`${RULE_SELECT} AND r.status = $2 ORDER BY r.priority, r.created_at`, [req.user.id, status])
    : await pool.query(`${RULE_SELECT} ORDER BY r.priority, r.created_at`, [req.user.id]);
  res.json(result.rows.map(toRule));
});

// ---- GET /api/rules/:id
router.get("/:id", async (req, res) => {
  const rule = await findMyRule(req.user.id, req.params.id);
  if (!rule) return res.status(404).json({ errors: ["Rule not found."] });
  res.json(toRule(rule));
});

// ---- GET /api/rules/:id/history: every split this rule took part in, newest first (PRD FR-17)
// Comes from split_allocations, which keep a snapshot of the rule at the time it ran.
router.get("/:id/history", async (req, res) => {
  const rule = await findMyRule(req.user.id, req.params.id);
  if (!rule) return res.status(404).json({ errors: ["Rule not found."] });
  const rows = (await pool.query(
    `SELECT e.id AS execution_id, e.created_at, e.trigger, sp.amount_kobo AS salary_kobo,
            a.requested_kobo, a.actual_kobo, a.status, a.skip_reason
     FROM split_allocations a
     JOIN split_executions e ON e.id = a.execution_id
     JOIN salary_payments sp ON sp.id = e.salary_payment_id
     WHERE a.rule_id = $1 AND e.user_id = $2
     ORDER BY e.created_at DESC
     LIMIT 50`,
    [rule.id, req.user.id]
  )).rows;
  res.json(rows.map((r) => ({
    executionId: r.execution_id, runAt: r.created_at, trigger: r.trigger, salaryKobo: Number(r.salary_kobo),
    requestedKobo: Number(r.requested_kobo), actualKobo: Number(r.actual_kobo), status: r.status, skipReason: r.skip_reason,
  })));
});

// ---- PUT /api/rules/:id: edit (reconfigure) a rule
router.put("/:id", async (req, res) => {
  const rule = await findMyRule(req.user.id, req.params.id);
  if (!rule) return res.status(404).json({ errors: ["Rule not found."] });
  const parsed = editSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  const e = parsed.data;

  await pool.query(
    "UPDATE split_rules SET name = $2, method = $3, value = $4, priority = $5 WHERE id = $1",
    [rule.id, e.name, e.method, e.value, e.priority]
  );
  await audit(req.user.id, "rule.update", rule.id);
  res.json(toRule(await findMyRule(req.user.id, rule.id)));
});

// ---- POST /api/rules/:id/activate: needs approved KYC (checked HERE, on the server)
router.post("/:id/activate", requireKyc, async (req, res) => {
  const rule = await findMyRule(req.user.id, req.params.id);
  if (!rule) return res.status(404).json({ errors: ["Rule not found."] });

  await pool.query("UPDATE split_rules SET status = 'active' WHERE id = $1", [rule.id]);
  await audit(req.user.id, "rule.activate", rule.id);
  res.json(toRule(await findMyRule(req.user.id, rule.id)));
});

// ---- POST /api/rules/:id/pause: stop future runs (pausing never needs KYC)
router.post("/:id/pause", async (req, res) => {
  const rule = await findMyRule(req.user.id, req.params.id);
  if (!rule) return res.status(404).json({ errors: ["Rule not found."] });

  await pool.query("UPDATE split_rules SET status = 'paused' WHERE id = $1", [rule.id]);
  await audit(req.user.id, "rule.pause", rule.id);
  res.json(toRule(await findMyRule(req.user.id, rule.id)));
});

// ---- DELETE /api/rules/:id: "soft delete": hidden from now on, but history is kept
router.delete("/:id", async (req, res) => {
  const rule = await findMyRule(req.user.id, req.params.id);
  if (!rule) return res.status(404).json({ errors: ["Rule not found."] });

  await pool.query("UPDATE split_rules SET deleted_at = now(), status = 'paused' WHERE id = $1", [rule.id]);
  await audit(req.user.id, "rule.delete", rule.id);
  res.status(204).end();   // 204 = "done, nothing to send back"
});

module.exports = router;