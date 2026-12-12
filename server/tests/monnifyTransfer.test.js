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

test("a transfer request includes the receiving account's name (Monnify requires it)", async () => {
  process.env.MONNIFY_API_KEY = "k";
  process.env.MONNIFY_SECRET = "s";
  process.env.MONNIFY_WALLET_ACCOUNT = "1945674236";
  const realFetch = global.fetch;
  let sentBody = null;
  global.fetch = async (url, options) => {
    const reply = (body) => ({ status: 200, json: async () => body });
    if (url.endsWith("/api/v1/auth/login")) return reply({ requestSuccessful: true, responseBody: { accessToken: "t", expiresIn: 3600 } });
    sentBody = JSON.parse(options.body);
    return reply({ requestSuccessful: true, responseBody: { status: "SUCCESS" } });
  };
  try {
    const result = await monnify.sendTransfer({
      reference: "r1", amountKobo: 500000, narration: "Upkeep",
      bankCode: "058", accountNumber: "0111946768", accountName: "MUM ADAEZE",
    });
    assert.strictEqual(result.status, "success");
    assert.strictEqual(sentBody.destinationAccountName, "MUM ADAEZE");
    assert.strictEqual(sentBody.amount, 5000);              // naira, not kobo
    assert.strictEqual(sentBody.sourceAccountNumber, "1945674236");
  } finally {
    global.fetch = realFetch;
  }
});

test("name enquiry uses Monnify's v2 address and returns the account name", async () => {
  process.env.MONNIFY_API_KEY = "k";
  process.env.MONNIFY_SECRET = "s";
  const realFetch = global.fetch;
  const called = [];
  global.fetch = async (url) => {
    called.push(url);
    const reply = (status, body) => ({ status, json: async () => body });
    if (url.endsWith("/api/v1/auth/login")) return reply(200, { requestSuccessful: true, responseBody: { accessToken: "t", expiresIn: 3600 } });
    return reply(200, { requestSuccessful: true, responseBody: { accountName: "MUM ADAEZE" } });
  };
  try {
    assert.deepStrictEqual(await monnify.validateAccount("058", "0111946768"), { accountName: "MUM ADAEZE" });
    assert.ok(called.some((u) => u.includes("/api/v2/disbursements/account/validate")));
  } finally {
    global.fetch = realFetch;
  }
});
