// Send the monthly split summary (PRD FR-24). Safe to run more than once.
// Usage:  node scripts/monthlySummary.js            (last month, Lagos time)
//         node scripts/monthlySummary.js 2026-11    (a chosen month)
// On Render this can run as a Cron Job on the 1st of each month.
require("dotenv").config();
const pool = require("../src/db/pool");
const { sendMonthlySummaries, processEmailOutbox, lastMonth } = require("../src/services/emailService");

(async () => {
  const result = await sendMonthlySummaries(process.argv[2] || lastMonth());
  console.log(`Summaries for ${result.month}: ${result.sent} new (of ${result.users} users with salary that month).`);
  await processEmailOutbox();   // email them now instead of waiting for the server's worker
  await pool.end();
})().catch((err) => { console.error(err); process.exit(1); });
