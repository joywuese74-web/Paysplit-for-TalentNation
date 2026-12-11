const test = require("node:test");
const assert = require("node:assert");
const crypto = require("node:crypto");

process.env.MONNIFY_SECRET = "test-secret";
const monnify = require("../src/adapters/monnify");

const salaryEvent = {
  eventType: "SUCCESSFUL_TRANSACTION",
  eventData: {
    transactionReference: "MNFY|20261211|000123",
    amountPaid: "250000.00",
    paymentStatus: "PAID",
    product: { type: "RESERVED_ACCOUNT", reference: "PAYSPLIT-abc" },
  },
};

test("a correctly signed body is accepted", () => {
  const body = Buffer.from(JSON.stringify(salaryEvent));
  const signature = crypto.createHmac("sha512", "test-secret").update(body).digest("hex");
  assert.strictEqual(monnify.verifyWebhook(body, signature), true);
});

test("a changed body is rejected (someone edited the amount)", () => {
  const body = Buffer.from(JSON.stringify(salaryEvent));
  const signature = monnify.signWebhook(body);
  const edited = Buffer.from(JSON.stringify(salaryEvent).replace("250000.00", "9999999.00"));
  assert.strictEqual(monnify.verifyWebhook(edited, signature), false);
});

test("a missing or fake signature is rejected", () => {
  const body = Buffer.from(JSON.stringify(salaryEvent));
  assert.strictEqual(monnify.verifyWebhook(body, undefined), false);
  assert.strictEqual(monnify.verifyWebhook(body, "fake"), false);
});

test("a salary event is turned into kobo with our account reference", () => {
  assert.deepStrictEqual(monnify.parseSalaryEvent(salaryEvent), {
    eventId: "MNFY|20261211|000123",
    accountReference: "PAYSPLIT-abc",
    amountKobo: 25000000,
  });
});

test("naira with kobo converts exactly (no rounding errors)", () => {
  const e = structuredClone(salaryEvent);
  e.eventData.amountPaid = "1234.56";
  assert.strictEqual(monnify.parseSalaryEvent(e).amountKobo, 123456);
});

test("events that are not a paid salary are ignored", () => {
  const notPaid = structuredClone(salaryEvent);
  notPaid.eventData.paymentStatus = "PENDING";
  const otherType = { ...salaryEvent, eventType: "SUCCESSFUL_DISBURSEMENT" };
  const zero = structuredClone(salaryEvent);
  zero.eventData.amountPaid = "0";
  assert.strictEqual(monnify.parseSalaryEvent(notPaid), null);
  assert.strictEqual(monnify.parseSalaryEvent(otherType), null);
  assert.strictEqual(monnify.parseSalaryEvent(zero), null);
});
