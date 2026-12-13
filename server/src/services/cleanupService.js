// Remove sign-ups that never verified their email, so unused accounts don't take up space.
//
// Who is removed: a CUSTOMER (never an admin) whose email is still unverified this many days
// after signing up. Such a person could never log in, so they have no wallets, rules, money or
// KYC; we still check that, and skip anyone who has any of it. Nothing financial is ever deleted.
// Runs when the server starts and then every 6 hours (see index.js).
const { withTransaction } = require("../db/tx");

const DAYS = 7;

async function removeUnverifiedAccounts(days = DAYS) {
  return withTransaction(async (db) => {
    const stale = (await db.query(
      `SELECT u.id
       FROM auth.users u JOIN profiles p ON p.id = u.id
       WHERE u.email_confirmed_at IS NULL
         AND u.created_at < now() - make_interval(days => $1)
         AND p.role = 'user'
         AND NOT EXISTS (SELECT 1 FROM wallets w WHERE w.user_id = p.id)
         AND NOT EXISTS (SELECT 1 FROM beneficiaries b WHERE b.user_id = p.id)
         AND NOT EXISTS (SELECT 1 FROM split_rules r WHERE r.user_id = p.id)
         AND NOT EXISTS (SELECT 1 FROM salary_accounts s WHERE s.user_id = p.id)
         AND NOT EXISTS (SELECT 1 FROM salary_payments sp WHERE sp.user_id = p.id)
         AND NOT EXISTS (SELECT 1 FROM kyc_checks k WHERE k.user_id = p.id)
         AND NOT EXISTS (SELECT 1 FROM transfers t WHERE t.user_id = p.id)
         AND NOT EXISTS (SELECT 1 FROM ledger_accounts a JOIN ledger_lines l ON l.account_id = a.id WHERE a.user_id = p.id)
       FOR UPDATE OF p`,
      [days]
    )).rows.map((r) => r.id);
    if (stale.length === 0) return 0;

    // Their empty ledger account and any notifications go first, then the sign-up itself
    // (deleting from auth.users also deletes the profile, ON DELETE CASCADE).
    await db.query("DELETE FROM notifications WHERE user_id = ANY($1)", [stale]);
    await db.query("DELETE FROM monthly_summaries WHERE user_id = ANY($1)", [stale]);
    await db.query("DELETE FROM ledger_accounts WHERE user_id = ANY($1)", [stale]);
    await db.query("DELETE FROM auth.users WHERE id = ANY($1)", [stale]);
    await db.query(
      "INSERT INTO audit_logs (action, metadata) VALUES ('account.unverified_removed', $1)",
      [{ count: stale.length, olderThanDays: days }]   // a count only: no names or emails are kept
    );
    return stale.length;
  });
}

// Start the clean-up: once now, then every 6 hours. unref() lets tests and scripts exit normally.
function startCleanup(everyMs = 6 * 60 * 60 * 1000) {
  const run = () => removeUnverifiedAccounts()
    .then((n) => n > 0 && console.log(`Removed ${n} unverified sign-up(s) older than ${DAYS} days.`))
    .catch((err) => console.error("Unverified clean-up:", err.message));
  run();
  const timer = setInterval(run, everyMs);
  timer.unref();
  return timer;
}

module.exports = { removeUnverifiedAccounts, startCleanup, DAYS };
