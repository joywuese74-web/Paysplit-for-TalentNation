// The "salary arrives, split it, save it" flow.
// Uses the pure engine (core/splitEngine) and ledger rules (core/ledger),
// and saves everything in ONE database transaction.
const { withTransaction } = require("../db/tx");
const { runSplit } = require("../core/splitEngine");
const { makeTransfer } = require("../core/ledger");
const ledger = require("../db/ledgerRepo");

const naira = (kobo) => "₦" + (kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 });

// 1. Record a confirmed salary ONCE, and post it to the ledger.
async function recordSalary({ userId, provider, providerReference, amountKobo, source = "live" }) {
  return withTransaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO salary_payments (user_id, provider, provider_reference, amount_kobo, status, source, received_at)
       VALUES ($1, $2, $3, $4, 'confirmed', $5, now())
       ON CONFLICT (provider_reference) DO NOTHING
       RETURNING id`,
      [userId, provider, providerReference, amountKobo, source]
    );

    // Nothing inserted means we've seen this reference before: a duplicate notification
    if (inserted.rows.length === 0) {
      const existing = await client.query(
        "SELECT id FROM salary_payments WHERE provider_reference = $1", [providerReference]
      );
      return { salaryPaymentId: existing.rows[0].id, duplicate: true };
    }
    const salaryPaymentId = inserted.rows[0].id;

    // Ledger: outside world -> user's salary account
    await ledger.postEntry(client, makeTransfer({
      reference: `salary:${providerReference}`,
      type: "salary_in",
      description: "Salary received",
      fromAccountId: await ledger.getSystemAccountId(client, "external_in"),
      toAccountId: await ledger.getSalaryAccountId(client, userId),
      amountKobo,
    }));

    await client.query(
      "INSERT INTO notifications (user_id, type, title, body) VALUES ($1, 'salary.received', 'Salary received', $2)",
      [userId, `${naira(amountKobo)} arrived in your salary account.`]
    );
    return { salaryPaymentId, duplicate: false };
  });
}

// 2. Split a confirmed salary ONCE, and save every result.
async function executeSplit(salaryPaymentId, trigger) {
  return withTransaction(async (client) => {
    // Lock this salary row: if two runs start at once, the second waits for the first
    const p = await client.query(
      `SELECT sp.*, pr.kyc_status FROM salary_payments sp
       JOIN profiles pr ON pr.id = sp.user_id
       WHERE sp.id = $1 FOR UPDATE OF sp`,
      [salaryPaymentId]
    );
    const payment = p.rows[0];
    if (!payment) throw new Error("Salary payment not found");
    if (payment.status !== "confirmed") return { status: "not_confirmed" };
    if (payment.kyc_status !== "approved") return { status: "kyc_required" };

    // Already split? Then do nothing.
    const already = await client.query(
      "SELECT id, status FROM split_executions WHERE salary_payment_id = $1", [salaryPaymentId]
    );
    if (already.rows[0]) {
      return { status: "already_split", executionId: already.rows[0].id, executionStatus: already.rows[0].status };
    }

    // Load ACTIVE rules with their destination names
    const rulesResult = await client.query(
      `SELECT r.*, COALESCE(w.name, b.name) AS destination_name
       FROM split_rules r
       LEFT JOIN wallets w ON w.id = r.wallet_id
       LEFT JOIN beneficiaries b ON b.id = r.beneficiary_id
       WHERE r.user_id = $1 AND r.status = 'active' AND r.deleted_at IS NULL`,
      [payment.user_id]
    );
    const rules = rulesResult.rows;
    const amountKobo = Number(payment.amount_kobo);

    // THE ENGINE (pure, tested) decides
    const result = runSplit(amountKobo, rules.map((r) => ({
      id: r.id, method: r.method, value: Number(r.value), priority: r.priority, createdAt: r.created_at,
    })));
    if (result.status === "no_active_rules") return { status: "no_active_rules" };

    const exec = await client.query(
      `INSERT INTO split_executions (salary_payment_id, user_id, trigger, status, total_allocated_kobo, remaining_kobo)
       VALUES ($1, $2, $3, 'pending', $4, $5) RETURNING id`,
      [salaryPaymentId, payment.user_id, trigger, result.totalAllocated, result.remaining]
    );
    const executionId = exec.rows[0].id;

    const salaryAccountId = await ledger.getSalaryAccountId(client, payment.user_id);
    const externalOutId = await ledger.getSystemAccountId(client, "external_out");
    const ruleById = Object.fromEntries(rules.map((r) => [r.id, r]));
    let anyPending = false;
    const saved = [];

    for (const a of result.allocations) {
      const r = ruleById[a.ruleId];
      const destinationType = r.wallet_id ? "wallet" : "beneficiary";

      // Wallets complete instantly; beneficiaries wait for the bank transfer
      let status = "skipped";
      if (a.status === "allocated") status = destinationType === "wallet" ? "success" : "pending";
      if (status === "pending") anyPending = true;

      // Save the allocation WITH a snapshot of the rule (history survives later edits)
      const alloc = await client.query(
        `INSERT INTO split_allocations
           (execution_id, rule_id, rule_name, destination_type, destination_id, destination_name,
            method, value, priority, requested_kobo, actual_kobo, status, skip_reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
        [executionId, r.id, r.name, destinationType, r.wallet_id || r.beneficiary_id, r.destination_name,
         r.method, r.value, r.priority, a.requested, a.actual, status, a.reason]
      );
      saved.push({ rule: r.name, destination: r.destination_name, requested: a.requested, actual: a.actual, status, reason: a.reason });

      if (a.status !== "allocated") continue;

      if (destinationType === "wallet") {
        // Ledger: salary -> wallet
        await ledger.postEntry(client, makeTransfer({
          reference: `alloc:${executionId}:${r.id}`,
          type: "wallet_allocation",
          description: `${r.name} -> ${r.destination_name}`,
          fromAccountId: salaryAccountId,
          toAccountId: await ledger.getWalletAccountId(client, r.wallet_id),
          amountKobo: a.actual,
        }));
      } else {
        // Ledger: salary -> outside world (reversed later if the transfer fails)
        await ledger.postEntry(client, makeTransfer({
          reference: `payout:${executionId}:${r.id}`,
          type: "beneficiary_transfer",
          description: `${r.name} -> ${r.destination_name}`,
          fromAccountId: salaryAccountId,
          toAccountId: externalOutId,
          amountKobo: a.actual,
        }));
        // A pending transfer with a UNIQUE idempotency key: a retry can never pay twice
        await client.query(
          `INSERT INTO transfers (allocation_id, beneficiary_id, idempotency_key, amount_kobo, status, user_id, source)
           VALUES ($1, $2, $3, $4, 'pending', $5, 'split')`,
          [alloc.rows[0].id, r.beneficiary_id, `transfer:${executionId}:${r.id}`, a.actual, payment.user_id]
        );
      }
    }

    const finalStatus = anyPending ? "pending" : result.status;
    await client.query("UPDATE split_executions SET status = $2 WHERE id = $1", [executionId, finalStatus]);

    await client.query(
      "INSERT INTO notifications (user_id, type, title, body) VALUES ($1, 'split.executed', 'Salary split', $2)",
      [payment.user_id, `${naira(result.totalAllocated)} allocated, ${naira(result.remaining)} remains in your salary account.`]
    );
    await client.query(
      "INSERT INTO audit_logs (actor_id, action, target_type, target_id, metadata) VALUES ($1, 'split.execute', 'split_execution', $2, $3)",
      [payment.user_id, executionId, JSON.stringify({ trigger })]
    );

    return {
      status: finalStatus,
      executionId,
      salaryKobo: amountKobo,
      totalAllocated: result.totalAllocated,
      remaining: result.remaining,
      allocations: saved,
    };
  });
}

module.exports = { recordSalary, executeSplit };