const express = require("express");
const { z } = require("zod");
const pool = require("../db/pool");
const { requireAuth, requireAdmin } = require("../middleware/auth");
const monnify = require("../adapters/monnify");
const { handleMonnifyWebhook } = require("../services/webhookService");
const kyc = require("../services/kycService");
const roles = require("../services/adminRoleService");
const { runSplit } = require("../core/splitEngine");
const emails = require("../services/emailService");

const router = express.Router();
router.use(requireAuth, requireAdmin);   // EVERY admin door: logged in AND an admin

const listErrors = (e) => e.issues.map((i) => i.message);

const simulateSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter the user's email"),
  amountKobo: z.number().int("Amount must be whole kobo").positive("Amount must be more than 0")
    .max(10_000_000_000, "Amount is too large for a test"),
});

// POST /api/admin/simulate-payment  { email, amountKobo }
// TEST TOOL: builds the same message Monnify sends when salary lands, signs it with our
// Monnify secret, and passes it through the SAME webhook code as a real payment.
// Saved with source 'admin_test' so it is never mistaken for real money.
router.post("/simulate-payment", async (req, res, next) => {
  try {
    const parsed = simulateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
    const { email, amountKobo } = parsed.data;

    const target = (await pool.query(
      `SELECT p.id, p.first_name, p.last_name, p.email, a.provider_ref, a.account_number, a.bank_name
       FROM profiles p LEFT JOIN salary_accounts a ON a.user_id = p.id AND a.status = 'active'
       WHERE p.email = $1`,
      [email]
    )).rows[0];
    if (!target) return res.status(404).json({ errors: ["No user with that email."] });
    if (!target.provider_ref) {
      return res.status(409).json({ errors: ["That user has no active salary account yet. They must finish identity verification first."] });
    }

    const reference = `SIM-${Date.now()}`;
    const payload = {
      eventType: "SUCCESSFUL_TRANSACTION",
      eventData: {
        transactionReference: reference,
        paymentReference: reference,
        amountPaid: (amountKobo / 100).toFixed(2),
        totalPayable: (amountKobo / 100).toFixed(2),
        currency: "NGN",
        paidOn: new Date().toISOString(),
        paymentStatus: "PAID",
        paymentMethod: "ACCOUNT_TRANSFER",
        paymentDescription: "Salary (admin test)",
        product: { type: "RESERVED_ACCOUNT", reference: target.provider_ref },
        destinationAccountInformation: { accountNumber: target.account_number, bankName: target.bank_name },
        customer: { email: target.email, name: `${target.first_name} ${target.last_name}` },
      },
    };
    const rawBody = Buffer.from(JSON.stringify(payload));
    const outcome = await handleMonnifyWebhook(rawBody, monnify.signWebhook(rawBody), { source: "admin_test" });

    await pool.query(
      "INSERT INTO audit_logs (actor_id, action, target_type, target_id, metadata) VALUES ($1, 'admin.simulate_payment', 'profile', $2, $3)",
      [req.user.id, target.id, { reference, amountKobo }]
    );
    res.status(201).json({ user: `${target.first_name} ${target.last_name}`, ...outcome });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/pay-in-preview?email=&amountKobo=   (PRD FR-32)
// Before a test pay-in: the user's salary account and ACTIVE split rules, in the order they run.
// With an amount, it also works out what each rule would get (the same split engine as a real salary).
router.get("/pay-in-preview", async (req, res) => {
  const email = z.string().trim().toLowerCase().email().safeParse(req.query.email ?? "");
  if (!email.success) return res.status(400).json({ errors: ["Enter the user's email"] });
  const amount = z.coerce.number().int().positive().max(10_000_000_000).safeParse(req.query.amountKobo);

  const u = (await pool.query(
    `SELECT p.id, p.first_name, p.last_name, p.email, p.kyc_status, a.account_number, a.account_name, a.bank_name
     FROM profiles p LEFT JOIN salary_accounts a ON a.user_id = p.id AND a.status = 'active'
     WHERE p.email = $1`,
    [email.data]
  )).rows[0];
  if (!u) return res.status(404).json({ errors: ["No user with that email."] });

  const rules = (await pool.query(
    `SELECT r.id, r.name, r.method, r.value, r.priority, r.created_at, COALESCE(w.name, b.name) AS destination,
            CASE WHEN r.wallet_id IS NOT NULL THEN 'wallet' ELSE 'beneficiary' END AS destination_type
     FROM split_rules r LEFT JOIN wallets w ON w.id = r.wallet_id LEFT JOIN beneficiaries b ON b.id = r.beneficiary_id
     WHERE r.user_id = $1 AND r.status = 'active' AND r.deleted_at IS NULL
     ORDER BY r.priority, r.created_at`,
    [u.id]
  )).rows;

  let estimate = null;
  if (amount.success) {
    const split = runSplit(amount.data, rules.map((r) => ({
      id: r.id, method: r.method, value: Number(r.value), priority: r.priority, createdAt: r.created_at,
    })));
    estimate = {
      status: split.status, allocatedKobo: split.totalAllocated, remainingKobo: split.remaining,
      allocations: split.allocations.map((a) => ({ ruleId: a.ruleId, requestedKobo: a.requested, actualKobo: a.actual, status: a.status, reason: a.reason })),
    };
  }

  res.json({
    user: { id: u.id, name: name(u), email: u.email },
    eligible: u.kyc_status === "approved" && Boolean(u.account_number),
    reason: u.kyc_status !== "approved" ? "The user hasn't finished identity verification."
      : !u.account_number ? "The user has no active salary account yet." : null,
    account: u.account_number ? { number: u.account_number, name: u.account_name, bank: u.bank_name } : null,
    rules: rules.map((r) => ({
      id: r.id, name: r.name, method: r.method, value: Number(r.value), priority: r.priority,
      destinationName: r.destination, destinationType: r.destination_type,
    })),
    estimate,
  });
});

// GET /api/admin/pay-in-runs: every test pay-in an admin has sent, newest first (PRD FR-32)
// Each run is in the audit log (who, when, amount, reference); we join it to the salary payment and its split.
router.get("/pay-in-runs", async (req, res) => {
  const rows = (await pool.query(
    `SELECT l.created_at, l.metadata->>'reference' AS reference, (l.metadata->>'amountKobo')::bigint AS amount_kobo,
            ad.first_name AS admin_first, ad.last_name AS admin_last,
            u.id AS user_id, u.first_name, u.last_name, u.email,
            sp.id AS payment_id, sp.status AS payment_status, e.status AS split_status
     FROM audit_logs l
     LEFT JOIN profiles ad ON ad.id = l.actor_id
     LEFT JOIN profiles u ON u.id = l.target_id
     LEFT JOIN salary_payments sp ON sp.provider_reference = l.metadata->>'reference'
     LEFT JOIN split_executions e ON e.salary_payment_id = sp.id
     WHERE l.action = 'admin.simulate_payment'
     ORDER BY l.created_at DESC
     LIMIT 200`
  )).rows;
  res.json(rows.map((r) => ({
    reference: r.reference, amountKobo: Number(r.amount_kobo), runAt: r.created_at,
    adminName: `${r.admin_first || ""} ${r.admin_last || ""}`.trim() || "Unknown admin",
    userId: r.user_id, userName: name(r), email: r.email,
    paymentId: r.payment_id,                 // null = the payment was never recorded
    paymentStatus: r.payment_status, splitStatus: r.split_status,
  })));
});

// POST /api/admin/monthly-summaries { month? }: send last month's split summary (PRD FR-24).
// Safe to press twice: each user gets at most one summary per month. Default = last month (Lagos time).
router.post("/monthly-summaries", async (req, res, next) => {
  try {
    const month = req.body?.month || emails.lastMonth();
    if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ errors: ["Month must look like 2026-11"] });
    const result = await emails.sendMonthlySummaries(month);
    await pool.query(
      "INSERT INTO audit_logs (actor_id, action, metadata) VALUES ($1, 'admin.monthly_summaries', $2)",
      [req.user.id, result]
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/webhook-events: the last 20 messages from Monnify (newest first)
router.get("/webhook-events", async (req, res) => {
  const rows = (await pool.query(
    `SELECT provider, event_id, payload->>'eventType' AS event_type,
            payload->'eventData'->>'amountPaid' AS amount, received_at, processed_at
     FROM webhook_events ORDER BY received_at DESC LIMIT 20`
  )).rows;
  res.json(rows.map((r) => ({
    provider: r.provider, eventId: r.event_id, eventType: r.event_type,
    amountKobo: r.amount ? Math.round(Number(r.amount) * 100) : null,
    receivedAt: r.received_at, processedAt: r.processed_at,
  })));
});

// GET /api/admin/kyc-reviews: users whose ID name didn't match, waiting for a decision
router.get("/kyc-reviews", async (req, res) => {
  res.json(await kyc.listReviews());
});

// POST /api/admin/kyc-reviews/:userId  { decision: "allow" | "reject" }
const decisionSchema = z.object({ decision: z.enum(["allow", "reject"], { message: "Decision must be allow or reject" }) });
router.post("/kyc-reviews/:userId", async (req, res, next) => {
  try {
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success || !z.string().uuid().safeParse(req.params.userId).success) {
      return res.status(400).json({ errors: parsed.success ? ["Invalid user."] : listErrors(parsed.error) });
    }
    res.json(await kyc.decideReview(req.user, req.params.userId, parsed.data.decision));
  } catch (err) {
    if (err instanceof kyc.KycError) return res.status(err.status).json({ errors: [err.message] });
    next(err);
  }
});

// ======================= Admins: who has admin access =======================

// GET /api/admin/admins: everyone with admin access
router.get("/admins", async (req, res) => {
  const rows = (await pool.query(
    "SELECT id, first_name, last_name, email, created_at FROM profiles WHERE role = 'admin' ORDER BY created_at"
  )).rows;
  res.json(rows.map((a) => ({ id: a.id, name: `${a.first_name} ${a.last_name}`.trim(), email: a.email, isYou: a.id === req.user.id })));
});

// GET /api/admin/admins/lookup?email=: find one user by their exact email, to make them an admin
router.get("/admins/lookup", async (req, res) => {
  const email = z.string().trim().email().safeParse(req.query.email ?? "");
  if (!email.success) return res.status(400).json({ errors: ["Enter the person's full email address."] });
  const p = (await pool.query(
    "SELECT id, first_name, last_name, email, role, kyc_status, created_at FROM profiles WHERE lower(email) = lower($1)", [email.data]
  )).rows[0];
  if (!p) return res.status(404).json({ errors: ["No PaySplit user has that email. They need to sign up first."] });
  res.json({ id: p.id, name: `${p.first_name} ${p.last_name}`.trim(), email: p.email, role: p.role, kycStatus: p.kyc_status, createdAt: p.created_at });
});

// POST /api/admin/admins { email }: make that user an admin (they're notified straight away)
router.post("/admins", async (req, res) => {
  const parsed = z.object({ email: z.string().trim().email("Enter the person's email") }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: listErrors(parsed.error) });
  try {
    res.status(201).json(await roles.grantAdmin(req.user, parsed.data.email));
  } catch (err) {
    if (err instanceof roles.RoleError) return res.status(err.status).json({ errors: [err.message] });
    throw err;
  }
});

// DELETE /api/admin/admins/:id: remove someone's admin access (not your own, never the last admin)
router.delete("/admins/:id", async (req, res) => {
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(404).json({ errors: ["That person isn't an admin."] });
  try {
    res.json(await roles.revokeAdmin(req.user, req.params.id));
  } catch (err) {
    if (err instanceof roles.RoleError) return res.status(err.status).json({ errors: [err.message] });
    throw err;
  }
});

// ======================= Admin dashboard (read-only views) =======================

const mask = (n) => (n ? "******" + n.slice(-4) : null);
const name = (r) => `${r.first_name} ${r.last_name}`.trim();

// GET /api/admin/overview: the 4 numbers + recent users + recent salary payments
router.get("/overview", async (req, res) => {
  const totals = (await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM profiles WHERE role = 'user') AS users,
       (SELECT COUNT(*) FROM profiles WHERE role = 'user' AND kyc_status = 'approved') AS verified,
       (SELECT COUNT(*) FROM profiles WHERE role = 'user' AND kyc_status IN ('pending', 'in_review')) AS pending,
       (SELECT COUNT(*) FROM profiles WHERE role = 'user' AND kyc_status = 'in_review') AS in_review,
       (SELECT COALESCE(SUM(amount_kobo), 0) FROM salary_payments WHERE status = 'confirmed') AS salary_total,
       (SELECT COUNT(*) FROM salary_payments WHERE status = 'confirmed') AS salary_count`
  )).rows[0];
  const users = (await pool.query(
    `SELECT id, first_name, last_name, email, kyc_status, created_at FROM profiles
     WHERE role = 'user' ORDER BY created_at DESC LIMIT 5`
  )).rows;
  const salaries = (await pool.query(
    `SELECT sp.id, sp.amount_kobo, sp.source, sp.status, sp.received_at, p.id AS user_id, p.first_name, p.last_name
     FROM salary_payments sp JOIN profiles p ON p.id = sp.user_id
     ORDER BY sp.received_at DESC LIMIT 5`
  )).rows;

  res.json({
    totalUsers: Number(totals.users),
    verifiedUsers: Number(totals.verified),
    pendingVerification: Number(totals.pending),
    inReview: Number(totals.in_review),
    totalSalaryPaidKobo: Number(totals.salary_total),
    salaryPayments: Number(totals.salary_count),
    recentUsers: users.map((u) => ({ id: u.id, name: name(u), email: u.email, kycStatus: u.kyc_status, createdAt: u.created_at })),
    recentSalaries: salaries.map((s) => ({
      id: s.id, userId: s.user_id, userName: name(s), amountKobo: Number(s.amount_kobo),
      source: s.source, status: s.status, receivedAt: s.received_at,
    })),
  });
});

// ---- Salary payments across the whole platform (PRD FR-31) ----
const paymentFilters = z.object({
  search: z.string().trim().max(60).catch(""),
  status: z.enum(["", "confirmed", "pending", "failed"]).catch(""),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")).catch(""),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")).catch(""),
});

// GET /api/admin/salary-payments?search=&status=&from=&to=
// Every salary payment, newest first. Dates are Lagos calendar days. Up to 200 rows.
router.get("/salary-payments", async (req, res) => {
  const f = paymentFilters.parse({
    search: req.query.search ?? "", status: req.query.status ?? "", from: req.query.from ?? "", to: req.query.to ?? "",
  });
  const rows = (await pool.query(
    `SELECT sp.id, sp.amount_kobo, sp.status, sp.source, sp.provider_reference,
            COALESCE(sp.received_at, sp.created_at) AS paid_at,
            p.id AS user_id, p.first_name, p.last_name, p.email,
            e.status AS split_status, e.total_allocated_kobo, e.remaining_kobo
     FROM salary_payments sp
     JOIN profiles p ON p.id = sp.user_id
     LEFT JOIN split_executions e ON e.salary_payment_id = sp.id
     WHERE ($1 = '' OR p.first_name ILIKE '%' || $1 || '%' OR p.last_name ILIKE '%' || $1 || '%'
                    OR p.email ILIKE '%' || $1 || '%' OR sp.provider_reference ILIKE '%' || $1 || '%')
       AND ($2 = '' OR sp.status = $2)
       AND ($3 = '' OR (COALESCE(sp.received_at, sp.created_at) AT TIME ZONE 'Africa/Lagos')::date >= $3::date)
       AND ($4 = '' OR (COALESCE(sp.received_at, sp.created_at) AT TIME ZONE 'Africa/Lagos')::date <= $4::date)
     ORDER BY paid_at DESC
     LIMIT 200`,
    [f.search, f.status, f.from, f.to]
  )).rows;
  res.json(rows.map((r) => ({
    id: r.id, userId: r.user_id, userName: name(r), email: r.email,
    amountKobo: Number(r.amount_kobo), status: r.status, source: r.source,
    providerReference: r.provider_reference, paidAt: r.paid_at,
    splitStatus: r.split_status,   // null = the salary was not split (e.g. no active rules)
    allocatedKobo: r.total_allocated_kobo == null ? null : Number(r.total_allocated_kobo),
    remainingKobo: r.remaining_kobo == null ? null : Number(r.remaining_kobo),
  })));
});

// GET /api/admin/salary-payments/:id: one payment, its salary account and the split it triggered
router.get("/salary-payments/:id", async (req, res) => {
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(404).json({ errors: ["Salary payment not found."] });
  const sp = (await pool.query(
    `SELECT sp.*, p.first_name, p.last_name, p.email, p.role,
            a.account_number, a.account_name, a.bank_name
     FROM salary_payments sp
     JOIN profiles p ON p.id = sp.user_id
     LEFT JOIN salary_accounts a ON a.user_id = sp.user_id
     WHERE sp.id = $1`,
    [req.params.id]
  )).rows[0];
  if (!sp) return res.status(404).json({ errors: ["Salary payment not found."] });

  // For a test pay-in: which admin sent it (from the audit log)
  const sentBy = (await pool.query(
    `SELECT ad.first_name, ad.last_name FROM audit_logs l JOIN profiles ad ON ad.id = l.actor_id
     WHERE l.action = 'admin.simulate_payment' AND l.metadata->>'reference' = $1 LIMIT 1`,
    [sp.provider_reference]
  )).rows[0];

  const execution = (await pool.query(
    "SELECT id, trigger, status, total_allocated_kobo, remaining_kobo, created_at FROM split_executions WHERE salary_payment_id = $1",
    [sp.id]
  )).rows[0];
  const allocations = execution ? (await pool.query(
    `SELECT rule_name, destination_type, destination_name, method, value, priority,
            requested_kobo, actual_kobo, status, skip_reason
     FROM split_allocations WHERE execution_id = $1 ORDER BY priority, created_at`,
    [execution.id]
  )).rows : [];

  res.json({
    id: sp.id, amountKobo: Number(sp.amount_kobo), currency: sp.currency, status: sp.status, source: sp.source,
    provider: sp.provider, providerReference: sp.provider_reference,
    paidAt: sp.received_at || sp.created_at,
    sentBy: sentBy ? name(sentBy) : null,
    user: { id: sp.user_id, name: name(sp), email: sp.email, isCustomer: sp.role === "user" },
    account: sp.account_number ? { number: sp.account_number, name: sp.account_name, bank: sp.bank_name } : null,
    split: execution ? {
      trigger: execution.trigger, status: execution.status, runAt: execution.created_at,
      allocatedKobo: Number(execution.total_allocated_kobo), remainingKobo: Number(execution.remaining_kobo),
      allocations: allocations.map((x) => ({
        ruleName: x.rule_name, destinationType: x.destination_type, destinationName: x.destination_name,
        method: x.method, value: Number(x.value), priority: x.priority,
        requestedKobo: Number(x.requested_kobo), actualKobo: Number(x.actual_kobo), status: x.status, skipReason: x.skip_reason,
      })),
    } : null,
  });
});

// GET /api/admin/users?search=: every user, with what the "Manage Users" table needs
router.get("/users", async (req, res) => {
  const search = z.string().trim().max(60).catch("").parse(req.query.search ?? "");
  const rows = (await pool.query(
    `SELECT p.id, p.first_name, p.last_name, p.email, p.kyc_status, p.created_at, p.avatar,
            a.account_number, a.bank_name,
            (SELECT COUNT(*) FROM wallets w WHERE w.user_id = p.id AND w.archived_at IS NULL) AS wallets,
            (SELECT COUNT(*) FROM split_rules r WHERE r.user_id = p.id AND r.status = 'active' AND r.deleted_at IS NULL) AS active_rules,
            (SELECT MAX(sp.received_at) FROM salary_payments sp WHERE sp.user_id = p.id AND sp.status = 'confirmed') AS last_salary_at,
            EXISTS (SELECT 1 FROM salary_payments sp WHERE sp.user_id = p.id AND sp.status = 'confirmed'
                      AND date_trunc('month', sp.received_at AT TIME ZONE 'Africa/Lagos') = date_trunc('month', now() AT TIME ZONE 'Africa/Lagos')) AS paid_this_month
     FROM profiles p
     LEFT JOIN salary_accounts a ON a.user_id = p.id AND a.status = 'active'
     WHERE p.role = 'user'
       AND ($1 = '' OR p.first_name ILIKE '%' || $1 || '%' OR p.last_name ILIKE '%' || $1 || '%' OR p.email ILIKE '%' || $1 || '%')
     ORDER BY p.created_at DESC
     LIMIT 100`,
    [search]
  )).rows;
  res.json(rows.map((u) => ({
    id: u.id, name: name(u), email: u.email, kycStatus: u.kyc_status, createdAt: u.created_at,
    avatarUrl: u.avatar || null, accountNumber: u.account_number, bankName: u.bank_name,
    walletsCount: Number(u.wallets), activeRules: Number(u.active_rules),
    lastSalaryAt: u.last_salary_at, paidThisMonth: u.paid_this_month,
  })));
});

// GET /api/admin/users/:id: one user's full picture for the detail tabs (read-only)
router.get("/users/:id", async (req, res) => {
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(404).json({ errors: ["User not found."] });
  const id = req.params.id;

  const u = (await pool.query("SELECT * FROM profiles WHERE id = $1 AND role = 'user'", [id])).rows[0];
  if (!u) return res.status(404).json({ errors: ["User not found."] });

  const [account, checks, wallets, beneficiaries, rules, splits, ledger] = await Promise.all([
    pool.query("SELECT account_number, account_name, bank_name, status, created_at FROM salary_accounts WHERE user_id = $1", [id]),
    pool.query("SELECT method, id_last4, step, result, reason, confidence, created_at FROM kyc_checks WHERE user_id = $1 ORDER BY created_at", [id]),
    pool.query(
      `SELECT w.id, w.name, w.category, w.target_kobo, w.accent_color, COALESCE(SUM(l.amount_kobo), 0) AS balance
       FROM wallets w JOIN ledger_accounts a ON a.wallet_id = w.id LEFT JOIN ledger_lines l ON l.account_id = a.id
       WHERE w.user_id = $1 AND w.archived_at IS NULL GROUP BY w.id ORDER BY w.created_at`, [id]),
    pool.query(
      `SELECT b.id, b.name, b.category, b.bank_name, b.account_number, b.account_name,
              (SELECT COALESCE(SUM(t.amount_kobo), 0) FROM transfers t WHERE t.beneficiary_id = b.id AND t.status = 'success') AS sent
       FROM beneficiaries b WHERE b.user_id = $1 AND b.archived_at IS NULL ORDER BY b.created_at`, [id]),
    pool.query(
      `SELECT r.id, r.name, r.method, r.value, r.priority, r.status, COALESCE(w.name, b.name) AS destination,
              CASE WHEN r.wallet_id IS NOT NULL THEN 'wallet' ELSE 'beneficiary' END AS destination_type
       FROM split_rules r LEFT JOIN wallets w ON w.id = r.wallet_id LEFT JOIN beneficiaries b ON b.id = r.beneficiary_id
       WHERE r.user_id = $1 AND r.deleted_at IS NULL ORDER BY r.priority, r.created_at`, [id]),
    pool.query(
      `SELECT e.id, e.trigger, e.status, e.total_allocated_kobo, e.remaining_kobo, e.created_at, sp.amount_kobo AS salary
       FROM split_executions e JOIN salary_payments sp ON sp.id = e.salary_payment_id
       WHERE e.user_id = $1 ORDER BY e.created_at DESC LIMIT 20`, [id]),
    pool.query(
      `SELECT e.id, e.type, e.description, e.created_at, lt.amount_kobo
       FROM ledger_entries e
       JOIN ledger_lines lt ON lt.entry_id = e.id AND lt.amount_kobo > 0
       JOIN ledger_lines lf ON lf.entry_id = e.id AND lf.amount_kobo < 0
       JOIN ledger_accounts fa ON fa.id = lf.account_id
       JOIN ledger_accounts ta ON ta.id = lt.account_id
       WHERE fa.user_id = $1 OR ta.user_id = $1
       ORDER BY e.created_at DESC LIMIT 30`, [id]),
  ]);

  const a = account.rows[0];
  res.json({
    profile: {
      id: u.id, firstName: u.first_name, lastName: u.last_name, avatarUrl: u.avatar || null,
      email: u.email, phone: u.phone, country: u.country,
      kycStatus: u.kyc_status, kycMethod: u.kyc_method, employer: u.employer,
      monthlySalaryKobo: u.monthly_salary_kobo === null ? null : Number(u.monthly_salary_kobo),
      expectedSalaryDay: u.expected_salary_day, createdAt: u.created_at,
    },
    salaryAccount: a ? { accountNumber: a.account_number, accountName: a.account_name, bankName: a.bank_name, status: a.status, createdAt: a.created_at } : null,
    kycChecks: checks.rows.map((c) => ({
      method: c.method, idLast4: c.id_last4, step: c.step, result: c.result, reason: c.reason,
      confidence: c.confidence === null ? null : Number(c.confidence), createdAt: c.created_at,
    })),
    wallets: wallets.rows.map((w) => ({
      id: w.id, name: w.name, category: w.category, accentColor: w.accent_color,
      balanceKobo: Number(w.balance), targetKobo: w.target_kobo === null ? null : Number(w.target_kobo),
    })),
    beneficiaries: beneficiaries.rows.map((b) => ({
      id: b.id, name: b.name, category: b.category, bankName: b.bank_name,
      accountNumberMasked: mask(b.account_number), accountName: b.account_name, totalSentKobo: Number(b.sent),
    })),
    rules: rules.rows.map((r) => ({
      id: r.id, name: r.name, method: r.method, value: Number(r.value), priority: r.priority, status: r.status,
      destinationName: r.destination, destinationType: r.destination_type,
    })),
    splits: splits.rows.map((s) => ({
      id: s.id, trigger: s.trigger, status: s.status, salaryKobo: Number(s.salary),
      allocatedKobo: Number(s.total_allocated_kobo), remainingKobo: Number(s.remaining_kobo), createdAt: s.created_at,
    })),
    transactions: ledger.rows.map((t) => ({
      id: t.id, type: t.type, description: t.description, amountKobo: Number(t.amount_kobo), createdAt: t.created_at,
    })),
  });
});

module.exports = router;
