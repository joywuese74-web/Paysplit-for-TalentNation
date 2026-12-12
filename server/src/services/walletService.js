// "Move to salary account" (PRD FR-11): move money from one of my wallets back to my salary account.
// The money never leaves PaySplit, so no bank or Monnify is involved: it's one ledger entry,
// wallet -> salary account. It's free and instant.
//
// Safety:
//   - only after KYC is approved (FR-06)
//   - the wallet row is LOCKED while we check the balance, so two moves at once can't overspend
//   - the browser makes one requestId when the user reaches the confirm step; it becomes the
//     ledger reference, which is UNIQUE, so a double click or refresh moves the money only once (FR-28)
const pool = require("../db/pool");
const { withTransaction } = require("../db/tx");
const { makeTransfer } = require("../core/ledger");
const ledger = require("../db/ledgerRepo");

class WalletError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const naira = (kobo) => "₦" + (kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 });

async function moveToSalary(user, walletId, { amountKobo, requestId }) {
  if (user.kyc_status !== "approved") {
    throw new WalletError(403, "Complete identity verification (KYC) to move money.");
  }
  const reference = `move:${requestId}`;

  return withTransaction(async (db) => {
    // Lock the wallet: a second move at the same moment waits here until this one is finished
    const wallet = (await db.query(
      "SELECT * FROM wallets WHERE id = $1 AND user_id = $2 AND archived_at IS NULL FOR UPDATE",
      [walletId, user.id]
    )).rows[0];
    if (!wallet) throw new WalletError(404, "Wallet not found.");

    const walletAccountId = await ledger.getWalletAccountId(db, wallet.id);
    const salaryAccountId = await ledger.getSalaryAccountId(db, user.id);

    // Pressed twice? The first press already moved the money: just report it.
    const done = (await db.query(
      `SELECT e.id FROM ledger_entries e JOIN ledger_lines l ON l.entry_id = e.id
       WHERE e.reference = $1 AND l.account_id = $2`,
      [reference, walletAccountId]
    )).rows[0];

    if (!done) {
      const balance = await ledger.balanceOfAccount(db, walletAccountId);
      if (amountKobo > balance) {
        throw new WalletError(422, `Not enough money in ${wallet.name}. Available: ${naira(balance)}.`);
      }
      await ledger.postEntry(db, makeTransfer({
        reference,
        type: "wallet_to_salary",
        description: `${wallet.name} -> Salary account`,
        fromAccountId: walletAccountId,
        toAccountId: salaryAccountId,
        amountKobo,
      }));
      await db.query(
        "INSERT INTO audit_logs (actor_id, action, target_type, target_id, metadata) VALUES ($1, 'wallet.move_to_salary', 'wallet', $2, $3)",
        [user.id, wallet.id, { amountKobo, reference }]
      );
    }

    return {
      walletName: wallet.name,
      amountKobo,
      feeKobo: 0,
      walletBalanceKobo: await ledger.balanceOfAccount(db, walletAccountId),
      salaryBalanceKobo: await ledger.balanceOfAccount(db, salaryAccountId),
      alreadyDone: Boolean(done),
    };
  });
}

module.exports = { WalletError, moveToSalary };
