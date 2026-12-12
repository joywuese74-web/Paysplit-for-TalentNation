// ADAPTER: Monnify (salary collection accounts for Nigeria). Follows the payment port in ports/paymentProvider.js.
// Docs: https://developers.monnify.com
const crypto = require("crypto");
const ProviderError = require("./ProviderError");

const baseUrl = () => process.env.MONNIFY_BASE_URL || "https://sandbox.monnify.com";

// Monnify needs a login token first. It lasts about an hour, so we keep it and reuse it.
let cachedToken = null;
let tokenExpiresAt = 0;

async function getToken() {
  if (cachedToken && Date.now() < tokenExpiresAt) return cachedToken;

  const { MONNIFY_API_KEY, MONNIFY_SECRET } = process.env;
  if (!MONNIFY_API_KEY || !MONNIFY_SECRET) throw new ProviderError("monnify", "MONNIFY_API_KEY or MONNIFY_SECRET missing in .env");

  const basic = Buffer.from(`${MONNIFY_API_KEY}:${MONNIFY_SECRET}`).toString("base64");
  const data = await send("/api/v1/auth/login", { method: "POST", auth: `Basic ${basic}` });
  if (!data.requestSuccessful) throw new ProviderError("monnify", `login failed: ${data.responseMessage}`);

  cachedToken = data.responseBody.accessToken;
  // expiresIn is in seconds; renew 5 minutes early to be safe
  tokenExpiresAt = Date.now() + (Number(data.responseBody.expiresIn) - 300) * 1000;
  return cachedToken;
}

// One place that talks to Monnify. Always returns Monnify's JSON reply (or throws if unreachable).
async function send(path, { method = "GET", body, auth }) {
  let res;
  try {
    res = await fetch(baseUrl() + path, {
      method,
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000),
    });
  } catch (err) {
    throw new ProviderError("monnify", `unreachable (${err.message})`);
  }
  if (res.status >= 500) throw new ProviderError("monnify", `HTTP ${res.status}`);
  const reply = await res.json().catch(() => ({ requestSuccessful: false, responseMessage: `HTTP ${res.status}` }));
  if (res.status === 404 && !reply.responseCode) reply.notFound = true;   // the address itself doesn't exist
  return reply;
}

function firstAccount(body) {
  const acc = body.accounts?.[0] || body;
  return { accountNumber: acc.accountNumber, accountName: acc.accountName || body.accountName, bankName: acc.bankName };
}

// Create (or fetch, if it already exists) the user's reserved salary account.
// The same reference always gives the same account, so retrying is safe.
async function createSalaryAccount({ reference, accountName, email, method, idNumber }) {
  const token = await getToken();
  const auth = `Bearer ${token}`;

  const created = await send("/api/v2/bank-transfer/reserved-accounts", {
    method: "POST",
    auth,
    body: {
      accountReference: reference,
      accountName,
      currencyCode: "NGN",
      contractCode: process.env.MONNIFY_CONTRACT,
      customerEmail: email,
      customerName: accountName,
      getAllAvailableBanks: true,
      ...(method === "BVN" ? { bvn: idNumber } : { nin: idNumber }),
    },
  });
  if (created.requestSuccessful) return firstAccount(created.responseBody);

  // Maybe we already created it on an earlier try: look it up by our reference
  const existing = await send(`/api/v2/bank-transfer/reserved-accounts/${encodeURIComponent(reference)}`, { auth });
  if (existing.requestSuccessful) return firstAccount(existing.responseBody);

  throw new ProviderError("monnify", `create reserved account failed: ${created.responseMessage}`);
}

// ---------- Webhooks (Monnify calling US when money arrives) ----------

// Monnify signs every webhook: HMAC-SHA512 of the exact raw body, using our secret key.
// If we make the same signature, the message really came from Monnify and wasn't changed.
function signWebhook(rawBody) {
  if (!process.env.MONNIFY_SECRET) throw new ProviderError("monnify", "MONNIFY_SECRET missing in .env");
  return crypto.createHmac("sha512", process.env.MONNIFY_SECRET).update(rawBody).digest("hex");
}

function verifyWebhook(rawBody, signature) {
  if (!signature) return false;
  const expected = Buffer.from(signWebhook(rawBody));
  const received = Buffer.from(String(signature));
  // timingSafeEqual: compares without leaking timing hints to an attacker
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

// Turn Monnify's message into what PaySplit needs, or null if it isn't a salary arriving.
// Monnify sends amounts in naira (e.g. 200000.00); we store kobo.
function parseSalaryEvent(payload) {
  const d = payload?.eventData || {};
  const isSalary = payload?.eventType === "SUCCESSFUL_TRANSACTION"
    && d.product?.type === "RESERVED_ACCOUNT"
    && d.paymentStatus === "PAID";
  if (!isSalary) return null;

  const amountKobo = Math.round(Number(d.amountPaid) * 100);
  if (!d.transactionReference || !d.product.reference || !Number.isSafeInteger(amountKobo) || amountKobo <= 0) return null;

  return {
    eventId: d.transactionReference,          // Monnify's unique id for this payment
    accountReference: d.product.reference,    // our PAYSPLIT-<userId> reference
    amountKobo,
  };
}

// ---------- Transfers (sending money OUT to a bank account) ----------
// Money leaves from our Monnify wallet (MONNIFY_WALLET_ACCOUNT).
// Monnify answers with a status; we turn it into one of ours:
//   success | failed | awaiting_otp (Monnify emailed a code that must be entered) | pending (still processing)
function toOurStatus(monnifyStatus) {
  const s = String(monnifyStatus || "").toUpperCase();
  if (s === "SUCCESS" || s === "COMPLETED") return "success";
  if (s === "FAILED" || s === "REVERSED" || s === "EXPIRED" || s === "OTP_EMAIL_DISPATCH_FAILED") return "failed";
  if (s === "PENDING_AUTHORIZATION") return "awaiting_otp";
  return "pending";   // PENDING, IN_PROGRESS, or anything new: check again later
}

async function authHeader() {
  return `Bearer ${await getToken()}`;
}

// Name check ("name enquiry"): whose account is this? Returns { accountName } or null if the bank says it doesn't exist.
// Monnify moved this to v2; we fall back to the old v1 address only if v2 isn't there.
async function validateAccount(bankCode, accountNumber) {
  const query = `accountNumber=${encodeURIComponent(accountNumber)}&bankCode=${encodeURIComponent(bankCode)}`;
  const auth = await authHeader();
  let data = await send(`/api/v2/disbursements/account/validate?${query}`, { auth });
  if (data.notFound) data = await send(`/api/v1/disbursements/account/validate?${query}`, { auth });

  if (!data.requestSuccessful || !data.responseBody?.accountName) {
    // Logged so we can see Monnify's exact reason in Render's logs
    console.error(`Name enquiry ${bankCode}/${accountNumber.slice(-4)}: ${data.responseMessage || "no account name returned"}`);
    return null;
  }
  return { accountName: data.responseBody.accountName };
}

// Ask Monnify for the current status of a transfer. Returns { status } or null if Monnify never received it.
async function getTransferStatus(reference) {
  const data = await send(
    `/api/v2/disbursements/single/summary?reference=${encodeURIComponent(reference)}`,
    { auth: await authHeader() }
  );
  if (!data.requestSuccessful || !data.responseBody) return null;
  return { status: toOurStatus(data.responseBody.status), detail: data.responseBody.status };
}

// Send money. The reference is OURS and never changes for the same transfer,
// so if this is retried Monnify refuses the duplicate and we just read the status instead.
async function sendTransfer({ reference, amountKobo, narration, bankCode, accountNumber, accountName }) {
  if (!process.env.MONNIFY_WALLET_ACCOUNT) throw new ProviderError("monnify", "MONNIFY_WALLET_ACCOUNT missing in .env");
  const data = await send("/api/v2/disbursements/single", {
    method: "POST",
    auth: await authHeader(),
    body: {
      amount: amountKobo / 100,                 // Monnify wants naira
      reference,
      narration: (narration || "PaySplit transfer").slice(0, 100),
      destinationBankCode: bankCode,
      destinationAccountNumber: accountNumber,
      destinationAccountName: accountName,      // Monnify requires the name on the receiving account
      currency: "NGN",
      sourceAccountNumber: process.env.MONNIFY_WALLET_ACCOUNT,
    },
  });

  if (data.requestSuccessful) {
    return { status: toOurStatus(data.responseBody?.status), detail: data.responseBody?.status };
  }
  // Already sent before (e.g. a retry)? Then read its real status.
  const existing = await getTransferStatus(reference);
  if (existing) return existing;
  // Monnify refused it outright (e.g. invalid account, transfers not enabled): no money left our wallet
  return { status: "failed", detail: data.responseMessage || "Transfer was refused" };
}

// Enter the one-time code Monnify emailed, to release a transfer that is awaiting_otp
async function authorizeTransfer(reference, code) {
  const data = await send("/api/v2/disbursements/single/validate-otp", {
    method: "POST",
    auth: await authHeader(),
    body: { reference, authorizationCode: code },
  });
  if (!data.requestSuccessful) return { status: "awaiting_otp", detail: data.responseMessage || "Code not accepted" };
  return { status: toOurStatus(data.responseBody?.status), detail: data.responseBody?.status };
}

// Webhook about a transfer we sent: { eventId, reference, status } or null if it isn't one
function parseTransferEvent(payload) {
  const type = payload?.eventType;
  const d = payload?.eventData || {};
  const map = { SUCCESSFUL_DISBURSEMENT: "success", FAILED_DISBURSEMENT: "failed", REVERSED_DISBURSEMENT: "failed" };
  if (!map[type] || !d.reference) return null;
  return {
    eventId: `${type}:${d.reference}`,
    reference: d.reference,
    status: map[type],
    detail: d.status || type,
    reversed: type === "REVERSED_DISBURSEMENT",   // the bank sent it back AFTER it had succeeded
  };
}

module.exports = {
  name: "monnify",
  createSalaryAccount, signWebhook, verifyWebhook, parseSalaryEvent,
  validateAccount, sendTransfer, getTransferStatus, authorizeTransfer, parseTransferEvent, toOurStatus,
};
