// PaySplit ledger: double-entry rules, pure logic (no database here).
// Every entry has 2+ lines. Each line adds (+) or removes (-) kobo from one account.
// The lines of an entry MUST add up to exactly zero: money is moved, never created.

// Check an entry is valid. Throws an error if anything is wrong.
function validateEntry(entry) {
  if (!entry || !entry.reference) {
    throw new Error("Every ledger entry needs a unique reference");
  }
  if (!Array.isArray(entry.lines) || entry.lines.length < 2) {
    throw new Error(`Entry ${entry.reference}: needs at least 2 lines`);
  }

  let total = 0;
  for (const line of entry.lines) {
    if (!line.accountId) {
      throw new Error(`Entry ${entry.reference}: every line needs an accountId`);
    }
    if (!Number.isSafeInteger(line.amountKobo) || line.amountKobo === 0) {
      throw new Error(`Entry ${entry.reference}: amounts must be whole, non-zero kobo`);
    }
    total += line.amountKobo;
  }

  if (total !== 0) {
    throw new Error(`Entry ${entry.reference} does not balance (off by ${total} kobo)`);
  }
  return true;
}

// Build a simple "move money from A to B" entry (2 lines), and check it.
function makeTransfer({ reference, type, description, fromAccountId, toAccountId, amountKobo }) {
  if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) {
    throw new Error("amountKobo must be a positive whole number");
  }
  if (fromAccountId === toAccountId) {
    throw new Error("Cannot move money from an account to itself");
  }

  const entry = {
    reference,
    type,
    description,
    lines: [
      { accountId: fromAccountId, amountKobo: -amountKobo },  // money leaves here
      { accountId: toAccountId,   amountKobo:  amountKobo },  // and arrives here
    ],
  };
  validateEntry(entry);
  return entry;
}

// An account's balance = the sum of all its lines. Never stored, always calculated.
function balanceOf(lines, accountId) {
  return lines
    .filter((line) => line.accountId === accountId)
    .reduce((sum, line) => sum + line.amountKobo, 0);
}

module.exports = { validateEntry, makeTransfer, balanceOf };