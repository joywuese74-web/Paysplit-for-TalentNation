// Sending money OUT of PaySplit to a bank account.
//
// Two kinds of transfer use the SAME code:
//   source 'wallet': the user presses "Send money" on a wallet
//   source 'split':  a split rule paid a beneficiary from the salary
//
// The life of a transfer:
//   1. In ONE database transaction: check the balance, save the transfer (status 'pending'),
//      and take the money out in the ledger (wallet/salary -> outside world).
//   2. Ask Monnify to send it. Monnify answers: success | failed | awaiting_otp | pending.
//   3. success -> done.   failed -> a REVERSAL puts the money back where it came from.
//      awaiting_otp -> the user enters the code Monnify emailed.   pending -> check again later
//      (or Monnify's webhook tells us).
//
// Safety:
//   - a UNIQUE idempotency key per transfer: a double click can't create two transfers
//   - our transfer id is the reference Monnify sees: a retry can't send the money twice
//   - money is only given back ONCE (the status can only change away from pending/awaiting_otp once)
const pool = require("../db/pool");
const { withTransaction } = require("../db/tx");
const { makeTransfer } = require("../core/ledger");
const ledger = require("../db/ledgerRepo");
const { paymentProviderFor } = require("../adapters/regionRouter");
const ProviderError = require("../adapters/ProviderError");

class TransferError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const naira = (kobo) => "₦" + (kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 });
const mask = (accountNumber) => "******" + String(accountNumber).slice(-4);
const OPEN = ["pending", "awaiting_otp", "retrying"];   // statuses that can still change

// Monnify's codes -> words a user understands
const REASONS = {
  FAILED: "The bank couldn't complete the transfer",
  REVERSED: "The bank sent the money back",
  REVERSED_DISBURSEMENT: "The bank sent the money back",
  FAILED_DISBURSEMENT: "The bank couldn't complete the transfer",
  EXPIRED: "The one-time code expired",
  OTP_EMAIL_DISPATCH_FAILED: "The one-time code couldn't be emailed",
};
const friendly = (reason) => REASONS[String(reason || "").toUpperCase()] || reason || "Transfer failed";

function providerFor(user) {
  const payments = paymentProviderFor(user.country);
  if (!payments) throw new TransferError(400, "Transfers aren't available in your country yet.");
  return payments;
}

// ---------- Name check before sending to a new account ----------
async function checkAccount(user, { bankCode, accountNumber }) {
  const payments = providerFor(user);
  try {
    const found = await payments.validateAccount(bankCode, accountNumber);
    if (!found) throw new TransferError(422, "We couldn't find that account. Check the bank and the 10-digit number.");
    return found;
  } catch (err) {
    if (err instanceof ProviderError) {
      console.error("Account check failed:", err.message);
      throw new TransferError(502, "We couldn't check that account right now. Please try again shortly.");
    }
    throw err;
  }
}

// ---------- 1. Send money from a wallet ----------
// body: { walletId, beneficiaryId } OR { walletId, newAccount: { bankCode, bankName, accountNumber, category } }
//       + amountKobo, narration, requestId (a random id the browser makes once per "Send" press)
async function sendFromWallet(user, body) {
  if (user.kyc_status !== "approved") throw new TransferError(403, "Complete identity verification (KYC) to send money.");
  const payments = providerFor(user);

  // A new account: check the name with the bank FIRST, then save it as a beneficiary
  let newAccountName = null;
  if (!body.beneficiaryId) {
    newAccountName = (await checkAccount(user, body.newAccount)).accountName;
  }

  const idempotencyKey = `send:${body.requestId}`;
  const transfer = await withTransaction(async (db) => {
    // Pressed twice? Return the transfer we already made.
    const again = (await db.query("SELECT * FROM transfers WHERE idempotency_key = $1 AND user_id = $2", [idempotencyKey, user.id])).rows[0];
    if (again) return { ...again, repeated: true };

    // Lock the wallet row: two sends at the same moment must wait for each other,
    // otherwise both could pass the balance check and overspend.
    const wallet = (await db.query(
      "SELECT * FROM wallets WHERE id = $1 AND user_id = $2 AND archived_at IS NULL FOR UPDATE",
      [body.walletId, user.id]
    )).rows[0];
    if (!wallet) throw new TransferError(404, "Wallet not found.");

    const walletAccountId = await ledger.getWalletAccountId(db, wallet.id);
    const balance = await ledger.balanceOfAccount(db, walletAccountId);
    if (body.amountKobo > balance) {
      throw new TransferError(422, `Not enough money in ${wallet.name}. Available: ${naira(balance)}.`);
    }

    // Who gets the money
    let beneficiary;
    if (body.beneficiaryId) {
      beneficiary = (await db.query(
        "SELECT * FROM beneficiaries WHERE id = $1 AND user_id = $2 AND archived_at IS NULL",
        [body.beneficiaryId, user.id]
      )).rows[0];
      if (!beneficiary) throw new TransferError(404, "Beneficiary not found.");
    } else {
      const a = body.newAccount;
      // Already saved this account before? Use it, don't save a duplicate.
      beneficiary = (await db.query(
        `SELECT * FROM beneficiaries WHERE user_id = $1 AND bank_code = $2 AND account_number = $3 AND archived_at IS NULL
         ORDER BY created_at LIMIT 1`,
        [user.id, a.bankCode, a.accountNumber]
      )).rows[0];
      if (!beneficiary) {
        beneficiary = (await db.query(
          `INSERT INTO beneficiaries (user_id, name, category, bank_code, bank_name, account_number, account_name)
           VALUES ($1, $2, $3, $4, $5, $6, $2) RETURNING *`,
          [user.id, newAccountName, a.category || "Other", a.bankCode, a.bankName, a.accountNumber]
        )).rows[0];
      }
    }

    const saved = (await db.query(
      `INSERT INTO transfers (user_id, source, wallet_id, beneficiary_id, idempotency_key, amount_kobo, narration, status)
       VALUES ($1, 'wallet', $2, $3, $4, $5, $6, 'pending') RETURNING *`,
      [user.id, wallet.id, beneficiary.id, idempotencyKey, body.amountKobo, body.narration || null]
    )).rows[0];

    // Ledger: wallet -> outside world. Same reference as the idempotency key, so the
    // Transactions page can show this transfer's live status.
    await ledger.postEntry(db, makeTransfer({
      reference: idempotencyKey,
      type: "beneficiary_transfer",
      description: `${wallet.name} -> ${beneficiary.name} (${beneficiary.bank_name} ${mask(beneficiary.account_number)})`,
      fromAccountId: walletAccountId,
      toAccountId: await ledger.getSystemAccountId(db, "external_out"),
      amountKobo: body.amountKobo,
    }));
    await db.query(
      "INSERT INTO audit_logs (actor_id, action, target_type, target_id, metadata) VALUES ($1, 'transfer.create', 'transfer', $2, $3)",
      [user.id, saved.id, { source: "wallet", walletId: wallet.id, amountKobo: body.amountKobo }]
    );
    return saved;
  });

  // Only a NEW transfer is sent to Monnify (a repeated press just shows the existing one)
  if (!transfer.repeated) await dispatch(transfer.id, payments);
  return getTransfer(user, transfer.id);
}

// ---------- 2. Ask the provider to send it ----------
async function dispatch(transferId, payments = paymentProviderFor("NG")) {
  const t = (await pool.query(
    `SELECT t.*, b.bank_code, b.account_number, b.name AS beneficiary_name, b.account_name
     FROM transfers t JOIN beneficiaries b ON b.id = t.beneficiary_id WHERE t.id = $1`,
    [transferId]
  )).rows[0];
  if (!t || !OPEN.includes(t.status)) return;

  await pool.query("UPDATE transfers SET attempts = attempts + 1, updated_at = now() WHERE id = $1", [t.id]);
  let result;
  try {
    result = await payments.sendTransfer({
      reference: t.id,
      amountKobo: Number(t.amount_kobo),
      narration: t.narration || "PaySplit",
      bankCode: t.bank_code,
      accountNumber: t.account_number,
      // the name the bank confirmed (from "Check account"), or the name the user saved
      accountName: t.account_name || t.beneficiary_name,
    });
  } catch (err) {
    // We don't know if Monnify got it (e.g. a timeout). Leave it open; "Check status" or the webhook settles it.
    console.error(`Transfer ${t.id}: send failed, will check later:`, err.message);
    await pool.query("UPDATE transfers SET status = 'retrying', updated_at = now() WHERE id = $1 AND status = 'pending'", [t.id]);
    return;
  }
  await applyStatus(t.id, result.status, result.detail);
}

// ---------- 3. Record the outcome (used by send, OTP, "check status" and the webhook) ----------
// reversed = the bank returned money AFTER the transfer had succeeded: give it back even then
async function applyStatus(transferId, status, detail, { reversed = false } = {}) {
  if (status === "success") return markSuccess(transferId);
  if (status === "failed") return markFailed(transferId, detail, reversed);
  // still open: remember the latest status
  await pool.query(
    `UPDATE transfers SET status = $2, provider_reference = $1::text, updated_at = now()
     WHERE id = $1 AND status = ANY($3)`,
    [transferId, status, OPEN]
  );
}

async function markSuccess(transferId) {
  await withTransaction(async (db) => {
    const t = (await db.query(
      `UPDATE transfers SET status = 'success', provider_reference = id::text, updated_at = now()
       WHERE id = $1 AND status = ANY($2) RETURNING *`,
      [transferId, OPEN]
    )).rows[0];
    if (!t) return;   // already settled earlier: do nothing
    if (t.allocation_id) await db.query("UPDATE split_allocations SET status = 'success' WHERE id = $1", [t.allocation_id]);
    await db.query(
      "INSERT INTO notifications (user_id, type, title, body, related_id) VALUES ($1, 'transfer.success', 'Transfer sent', $2, $3)",
      [t.user_id, `${naira(Number(t.amount_kobo))} was sent successfully.`, t.id]
    );
  });
}

async function markFailed(transferId, reason, reversed = false) {
  const canChange = reversed ? [...OPEN, "success"] : OPEN;
  await withTransaction(async (db) => {
    const t = (await db.query(
      `UPDATE transfers SET status = 'failed', failure_reason = $3, updated_at = now()
       WHERE id = $1 AND status = ANY($2) RETURNING *`,
      [transferId, canChange, friendly(reason).slice(0, 200)]
    )).rows[0];
    if (!t) return;   // already settled: the money was never given back twice

    // REVERSAL: outside world -> back where the money came from
    let backTo;
    let where;
    if (t.source === "wallet") {
      backTo = await ledger.getWalletAccountId(db, t.wallet_id);
      where = "your wallet";
    } else {
      backTo = await ledger.getSalaryAccountId(db, t.user_id);
      where = "your salary account";
      await db.query("UPDATE split_allocations SET status = 'failed' WHERE id = $1", [t.allocation_id]);
    }
    await ledger.postEntry(db, makeTransfer({
      reference: `reversal:${t.id}`,
      type: "reversal",
      description: `Transfer failed, money returned (${t.failure_reason})`,
      fromAccountId: await ledger.getSystemAccountId(db, "external_out"),
      toAccountId: backTo,
      amountKobo: Number(t.amount_kobo),
    }));
    await db.query(
      "INSERT INTO notifications (user_id, type, title, body, related_id) VALUES ($1, 'transfer.failed', 'Transfer failed', $2, $3)",
      [t.user_id, `${naira(Number(t.amount_kobo))} couldn't be sent and has been returned to ${where}.`, t.id]
    );
  });
}

// ---------- User actions on an existing transfer ----------
async function ownTransfer(user, transferId) {
  const t = (await pool.query("SELECT * FROM transfers WHERE id = $1 AND user_id = $2", [transferId, user.id])).rows[0];
  if (!t) throw new TransferError(404, "Transfer not found.");
  return t;
}

// Enter the one-time code
async function authorize(user, transferId, code) {
  const t = await ownTransfer(user, transferId);
  if (t.status !== "awaiting_otp") throw new TransferError(409, "This transfer isn't waiting for a code.");
  let result;
  try {
    result = await providerFor(user).authorizeTransfer(t.id, code);
  } catch (err) {
    if (err instanceof ProviderError) throw new TransferError(502, "We couldn't reach our payment partner. Try again shortly.");
    throw err;
  }
  if (result.status === "awaiting_otp") throw new TransferError(422, "That code wasn't accepted. Check the email and try again.");
  await applyStatus(t.id, result.status, result.detail);
  return getTransfer(user, t.id);
}

// "Check status": send it if it was never sent, otherwise ask Monnify where it is
async function refresh(user, transferId) {
  const t = await ownTransfer(user, transferId);
  if (!OPEN.includes(t.status)) return getTransfer(user, t.id);
  const payments = providerFor(user);

  if (t.attempts === 0) {
    await dispatch(t.id, payments);   // e.g. a split payout that hasn't been sent yet
  } else {
    try {
      const found = await payments.getTransferStatus(t.id);
      if (found) await applyStatus(t.id, found.status, found.detail);
      else await dispatch(t.id, payments);   // Monnify never got it: safe to send now
    } catch (err) {
      if (err instanceof ProviderError) throw new TransferError(502, "We couldn't reach our payment partner. Try again shortly.");
      throw err;
    }
  }
  return getTransfer(user, t.id);
}

// Send every split payout of this user that has never been sent (called after a salary is split)
async function sendPendingPayouts(userId) {
  const rows = (await pool.query(
    "SELECT id FROM transfers WHERE user_id = $1 AND source = 'split' AND status = 'pending' AND attempts = 0 ORDER BY created_at",
    [userId]
  )).rows;
  for (const r of rows) await dispatch(r.id);
}

// ---------- Reading ----------
function toTransfer(r) {
  return {
    id: r.id,
    source: r.source,
    status: r.status,
    amountKobo: Number(r.amount_kobo),
    narration: r.narration,
    reference: r.provider_reference || r.idempotency_key,   // shown on the receipt
    failureReason: r.failure_reason,
    walletName: r.wallet_name,
    ruleName: r.rule_name,
    beneficiary: { id: r.beneficiary_id, name: r.beneficiary_name, bankName: r.bank_name, accountNumberMasked: mask(r.account_number) },
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const TRANSFER_SELECT = `
  SELECT t.*, b.name AS beneficiary_name, b.bank_name, b.account_number, w.name AS wallet_name, a.rule_name
  FROM transfers t
  JOIN beneficiaries b ON b.id = t.beneficiary_id
  LEFT JOIN wallets w ON w.id = t.wallet_id
  LEFT JOIN split_allocations a ON a.id = t.allocation_id`;

async function getTransfer(user, transferId) {
  const r = (await pool.query(`${TRANSFER_SELECT} WHERE t.id = $1 AND t.user_id = $2`, [transferId, user.id])).rows[0];
  if (!r) throw new TransferError(404, "Transfer not found.");
  return toTransfer(r);
}

async function listTransfers(user, { walletId, beneficiaryId } = {}) {
  const params = [user.id];
  let extra = "";
  if (walletId) { params.push(walletId); extra += ` AND t.wallet_id = $${params.length}`; }
  if (beneficiaryId) { params.push(beneficiaryId); extra += ` AND t.beneficiary_id = $${params.length}`; }
  const rows = (await pool.query(`${TRANSFER_SELECT} WHERE t.user_id = $1${extra} ORDER BY t.created_at DESC LIMIT 30`, params)).rows;
  return rows.map(toTransfer);
}

module.exports = {
  TransferError, checkAccount, sendFromWallet, dispatch, applyStatus, authorize, refresh,
  sendPendingPayouts, getTransfer, listTransfers,
};
