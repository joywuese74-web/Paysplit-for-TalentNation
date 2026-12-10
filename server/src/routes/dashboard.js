const express = require("express");
const pool = require("../db/pool");
const { requireAuth } = require("../middleware/auth");
const { nextExpectedDate } = require("../core/dates");

const router = express.Router();
router.use(requireAuth);

// GET /api/dashboard: the summary cards (PRD FR-21). Every number comes from the ledger or confirmed records.
router.get("/", async (req, res) => {
  const userId = req.user.id;
  const one = async (sql, params = [userId]) => (await pool.query(sql, params)).rows[0];

  const salaryAccount = await one(
    "SELECT account_number, account_name, bank_name, status FROM salary_accounts WHERE user_id = $1"
  );

  // Balances: summed from ledger lines, never stored
  const salaryBalance = await one(
    `SELECT COALESCE(SUM(l.amount_kobo), 0) AS kobo FROM ledger_lines l
     JOIN ledger_accounts a ON a.id = l.account_id
     WHERE a.user_id = $1 AND a.type = 'salary'`
  );
  const walletsTotal = await one(
    `SELECT COALESCE(SUM(l.amount_kobo), 0) AS kobo, COUNT(DISTINCT a.id) AS wallets FROM ledger_accounts a
     LEFT JOIN ledger_lines l ON l.account_id = a.id
     WHERE a.user_id = $1 AND a.type = 'wallet'`
  );

  // This month and last month, in LAGOS time
  const received = await one(
    `SELECT
       COALESCE(SUM(amount_kobo) FILTER (WHERE (received_at AT TIME ZONE 'Africa/Lagos')
         >= date_trunc('month', now() AT TIME ZONE 'Africa/Lagos')), 0) AS this_month,
       COALESCE(SUM(amount_kobo) FILTER (WHERE (received_at AT TIME ZONE 'Africa/Lagos')
         >= date_trunc('month', now() AT TIME ZONE 'Africa/Lagos') - interval '1 month'
         AND (received_at AT TIME ZONE 'Africa/Lagos') < date_trunc('month', now() AT TIME ZONE 'Africa/Lagos')), 0) AS last_month
     FROM salary_payments WHERE user_id = $1 AND status = 'confirmed'`
  );
  const allocated = await one(
    `SELECT
       COALESCE(SUM(a.actual_kobo) FILTER (WHERE a.status = 'success'), 0) AS success,
       COALESCE(SUM(a.actual_kobo) FILTER (WHERE a.status = 'pending'), 0) AS pending
     FROM split_allocations a JOIN split_executions e ON e.id = a.execution_id
     WHERE e.user_id = $1 AND (e.created_at AT TIME ZONE 'Africa/Lagos')
       >= date_trunc('month', now() AT TIME ZONE 'Africa/Lagos')`
  );
  const rules = await one(
    "SELECT COUNT(*) FILTER (WHERE status = 'active') AS active FROM split_rules WHERE user_id = $1 AND deleted_at IS NULL"
  );

  const thisMonth = Number(received.this_month);
  const lastMonth = Number(received.last_month);

  // What the user still needs to do (shown as prompts)
  const setupPrompts = [];
  if (req.user.kyc_status !== "approved") setupPrompts.push("Complete identity verification (KYC) to unlock salary splitting.");
  if (!req.user.phone || !req.user.country) setupPrompts.push("Add your country and phone number.");
  if (!req.user.expected_salary_day) setupPrompts.push("Set the day your salary usually arrives.");
  if (!salaryAccount) setupPrompts.push("Your salary account will be created after KYC approval.");
  if (Number(rules.active) === 0) setupPrompts.push("Create and activate at least one split rule.");

  res.json({
    salaryAccount: salaryAccount
      ? { accountNumber: salaryAccount.account_number, accountName: salaryAccount.account_name,
          bankName: salaryAccount.bank_name, status: salaryAccount.status }
      : null,
    salaryBalanceKobo: Number(salaryBalance.kobo),       // = salary remaining in the collection account
    salaryReceivedThisMonthKobo: thisMonth,
    changeFromLastMonthPercent: lastMonth > 0 ? Math.round(((thisMonth - lastMonth) * 100) / lastMonth) : null,
    allocatedThisMonthKobo: Number(allocated.success),   // successful only
    pendingThisMonthKobo: Number(allocated.pending),     // never counted as successful
    walletsTotalKobo: Number(walletsTotal.kobo),
    walletsCount: Number(walletsTotal.wallets),
    activeRules: Number(rules.active),
    kycStatus: req.user.kyc_status,
    expectedSalaryDay: req.user.expected_salary_day,
    nextExpectedSalaryDate: nextExpectedDate(req.user.expected_salary_day),   // an ESTIMATE, not a confirmation
    salaryStatusThisMonth: thisMonth > 0 ? "received" : "awaited",
    setupPrompts,
  });
});

module.exports = router;