const test = require("node:test");
const assert = require("node:assert");
const monnify = require("../src/adapters/monnify");

test("Monnify transfer statuses become our 4 statuses", () => {
  assert.strictEqual(monnify.toOurStatus("SUCCESS"), "success");
  assert.strictEqual(monnify.toOurStatus("COMPLETED"), "success");
  assert.strictEqual(monnify.toOurStatus("FAILED"), "failed");
  assert.strictEqual(monnify.toOurStatus("REVERSED"), "failed");
  assert.strictEqual(monnify.toOurStatus("PENDING_AUTHORIZATION"), "awaiting_otp");
  assert.strictEqual(monnify.toOurStatus("PENDING"), "pending");
  assert.strictEqual(monnify.toOurStatus("IN_PROGRESS"), "pending");
});

test("an unknown status is treated as still pending (never as success)", () => {
  assert.strictEqual(monnify.toOurStatus("SOMETHING_NEW"), "pending");
  assert.strictEqual(monnify.toOurStatus(undefined), "pending");
});

test("transfer webhooks are read correctly", () => {
  const ok = { eventType: "SUCCESSFUL_DISBURSEMENT", eventData: { reference: "abc", status: "SUCCESS" } };
  const bad = { eventType: "FAILED_DISBURSEMENT", eventData: { reference: "abc" } };
  const back = { eventType: "REVERSED_DISBURSEMENT", eventData: { reference: "abc" } };
  assert.deepStrictEqual(monnify.parseTransferEvent(ok), { eventId: "SUCCESSFUL_DISBURSEMENT:abc", reference: "abc", status: "success", detail: "SUCCESS", reversed: false });
  assert.strictEqual(monnify.parseTransferEvent(bad).status, "failed");
  assert.strictEqual(monnify.parseTransferEvent(back).status, "failed");
  assert.strictEqual(monnify.parseTransferEvent(back).reversed, true);
});

test("a reversal is a different event from the success before it (both are handled)", () => {
  const ok = monnify.parseTransferEvent({ eventType: "SUCCESSFUL_DISBURSEMENT", eventData: { reference: "abc" } });
  const back = monnify.parseTransferEvent({ eventType: "REVERSED_DISBURSEMENT", eventData: { reference: "abc" } });
  assert.notStrictEqual(ok.eventId, back.eventId);
});

test("salary events are not mistaken for transfer events", () => {
  assert.strictEqual(monnify.parseTransferEvent({ eventType: "SUCCESSFUL_TRANSACTION", eventData: { reference: "x" } }), null);
});
