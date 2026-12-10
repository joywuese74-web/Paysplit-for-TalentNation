// DEVELOPER TOOL: pretend a salary arrived, then (optionally) split it.
// Clearly labelled provider "simulation", source "admin_test".
// The real path (Monnify webhook) uses the SAME two functions.
// Usage: node scripts/simulateSalary.js <email> <amountInNaira> [reference] [record-only]
require("dotenv").config();
const pool = require("../src/db/pool");
const { recordSalary, executeSplit } = require("../src/services/splitService");

async function main() {
  const [email, amountNaira, reference, mode] = process.argv.slice(2);
  if (!email || !amountNaira) {
    console.log("Usage: node scripts/simulateSalary.js <email> <amountInNaira> [reference] [record-only]");
    return;
  }

  const user = await pool.query("SELECT id FROM profiles WHERE email = $1", [email]);
  if (!user.rows[0]) throw new Error("No user with that email");

  const amountKobo = Math.round(Number(amountNaira) * 100);
  const providerReference = reference || `sim-${Date.now()}`;

  const salary = await recordSalary({
    userId: user.rows[0].id, provider: "simulation", providerReference, amountKobo, source: "admin_test",
  });
  console.log(salary.duplicate
    ? `Salary "${providerReference}" was ALREADY recorded. It will not be recorded twice.`
    : `Salary "${providerReference}" recorded.`);

  if (mode === "record-only") {
    console.log("Recorded only (not split). Use Run Now to split it.");
    return;
  }

  const split = await executeSplit(salary.salaryPaymentId, "admin");
  console.log(JSON.stringify(split, null, 2));
}

main()
  .catch((err) => { console.error("Error:", err.message); process.exitCode = 1; })
  .finally(() => pool.end());