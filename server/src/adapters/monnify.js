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
  return res.json().catch(() => ({ requestSuccessful: false, responseMessage: `HTTP ${res.status}` }));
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

module.exports = { name: "monnify", createSalaryAccount, signWebhook, verifyWebhook, parseSalaryEvent };
