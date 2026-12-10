// Saves ledger entries to the database.
// The RULES (must balance, whole kobo...) live in core/ledger.js; this file only stores.
// Every function takes "client" so it can run inside a transaction.
const { validateEntry } = require("../core/ledger");

// Find a user's salary account in the ledger (created by the sign-up trigger)
async function getSalaryAccountId(client, userId) {
  const r = await client.query(
    "SELECT id FROM ledger_accounts WHERE user_id = $1 AND type = 'salary'", [userId]
  );
  if (!r.rows[0]) throw new Error(`No salary ledger account for user ${userId}`);
  return r.rows[0].id;
}

// Find a wallet's account in the ledger (created with the wallet)
async function getWalletAccountId(client, walletId) {
  const r = await client.query("SELECT id FROM ledger_accounts WHERE wallet_id = $1", [walletId]);
  if (!r.rows[0]) throw new Error(`No ledger account for wallet ${walletId}`);
  return r.rows[0].id;
}

// The "outside world" accounts: external_in (money arriving) and external_out (money leaving)
async function getSystemAccountId(client, type) {
  const r = await client.query(
    "SELECT id FROM ledger_accounts WHERE type = $1 AND user_id IS NULL", [type]
  );
  if (!r.rows[0]) throw new Error(`Missing system ledger account: ${type}`);
  return r.rows[0].id;
}

// Save one entry + its lines. Refuses anything that doesn't balance.
// A repeated reference makes the database refuse it (UNIQUE), so nothing is posted twice.
async function postEntry(client, entry) {
  validateEntry(entry);   // the seatbelt: same check your tests prove

  const saved = await client.query(
    "INSERT INTO ledger_entries (reference, type, description) VALUES ($1, $2, $3) RETURNING id",
    [entry.reference, entry.type, entry.description || null]
  );
  const entryId = saved.rows[0].id;

  for (const line of entry.lines) {
    await client.query(
      "INSERT INTO ledger_lines (entry_id, account_id, amount_kobo) VALUES ($1, $2, $3)",
      [entryId, line.accountId, line.amountKobo]
    );
  }
  return entryId;
}

// Balance = sum of the account's lines (never stored)
async function balanceOfAccount(client, accountId) {
  const r = await client.query(
    "SELECT COALESCE(SUM(amount_kobo), 0) AS balance FROM ledger_lines WHERE account_id = $1",
    [accountId]
  );
  return Number(r.rows[0].balance);
}

module.exports = { getSalaryAccountId, getWalletAccountId, getSystemAccountId, postEntry, balanceOfAccount };