// What happens when Monnify tells us money arrived in a salary account:
//   1. check the signature (is it really Monnify?)
//   2. save the event ONCE in webhook_events (UNIQUE provider + event_id)
//   3. find whose salary account it is
//   4. record the salary ONCE and split it automatically
//   5. mark the event as processed
// If anything fails before step 5, Monnify sends it again later. That is safe:
// recordSalary and executeSplit both refuse to do the same work twice.
const pool = require("../db/pool");
const monnify = require("../adapters/monnify");
const { recordSalary, executeSplit } = require("./splitService");
const transfers = require("./transferService");

class WebhookError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// source: "live" for real Monnify calls, "admin_test" for the admin's simulator
async function handleMonnifyWebhook(rawBody, signature, { source = "live" } = {}) {
  if (!monnify.verifyWebhook(rawBody, signature)) throw new WebhookError(401, "Invalid signature");

  let payload;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw new WebhookError(400, "Body is not valid JSON");
  }

  const event = monnify.parseSalaryEvent(payload);
  const transferEvent = event ? null : monnify.parseTransferEvent(payload);
  const eventId = event?.eventId
    || transferEvent?.eventId
    || payload?.eventData?.transactionReference
    || `${payload?.eventType || "unknown"}:${Date.now()}`;

  // Save the event. If it's already there, this changes nothing.
  await pool.query(
    `INSERT INTO webhook_events (provider, event_id, payload) VALUES ('monnify', $1, $2)
     ON CONFLICT (provider, event_id) DO NOTHING`,
    [eventId, payload]
  );
  const saved = (await pool.query(
    "SELECT id, processed_at FROM webhook_events WHERE provider = 'monnify' AND event_id = $1", [eventId]
  )).rows[0];
  if (saved.processed_at) return { result: "duplicate", eventId };

  const markProcessed = () => pool.query("UPDATE webhook_events SET processed_at = now() WHERE id = $1", [saved.id]);

  // A transfer WE sent has finished (success, failed or reversed)
  if (transferEvent) {
    const isOurs = /^[0-9a-f-]{36}$/i.test(transferEvent.reference);   // our references are transfer ids
    if (isOurs) await transfers.applyStatus(transferEvent.reference, transferEvent.status, transferEvent.detail, { reversed: transferEvent.reversed });
    await markProcessed();
    return { result: isOurs ? "transfer_updated" : "ignored", eventId };
  }

  if (!event) {   // not a salary arriving (e.g. another kind of Monnify event): keep it, do nothing
    await markProcessed();
    return { result: "ignored", eventId };
  }

  const account = (await pool.query(
    "SELECT user_id FROM salary_accounts WHERE provider_ref = $1 AND status = 'active'", [event.accountReference]
  )).rows[0];
  if (!account) {
    console.error(`Webhook ${eventId}: no active salary account for ${event.accountReference}`);
    await markProcessed();
    return { result: "unknown_account", eventId };
  }

  const salary = await recordSalary({
    userId: account.user_id,
    provider: "monnify",
    providerReference: event.eventId,
    amountKobo: event.amountKobo,
    source,
  });
  const split = await executeSplit(salary.salaryPaymentId, "auto");

  await markProcessed();

  // Send any beneficiary payouts this split created. Not awaited: Monnify gets its reply
  // straight away; if sending fails, the transfers stay open and can be checked later.
  transfers.sendPendingPayouts(account.user_id)
    .catch((err) => console.error("Sending split payouts failed:", err.message));
  return { result: "processed", eventId, salaryPaymentId: salary.salaryPaymentId, amountKobo: event.amountKobo, split };
}

module.exports = { WebhookError, handleMonnifyWebhook };
