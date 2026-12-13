// Transactional emails (PRD FR-24): the parts that need no database or email provider
const test = require("node:test");
const assert = require("node:assert");
const { EMAILS, layout, lastMonth } = require("../src/services/emailService");

test("service emails can't be turned off; salary and receipts can", () => {
  assert.equal(EMAILS["kyc.approved"].kind, "service");
  assert.equal(EMAILS["transfer.failed"].kind, "service");
  assert.equal(EMAILS["salary.received"].kind, "optional");
  assert.equal(EMAILS["transfer.success"].kind, "optional");
  assert.equal(EMAILS["summary.monthly"].kind, "optional");
  assert.equal(EMAILS["role.admin_granted"], undefined);   // not every notification is an email
});

test("email text is escaped, so a name can't inject HTML", () => {
  const { html, text } = layout({ name: "<b>Ada</b>", title: "Salary received", body: "₦450,000.00 arrived.", kind: "optional" });
  assert.ok(html.includes("&lt;b&gt;Ada&lt;/b&gt;"));
  assert.ok(!html.includes("<b>Ada</b>"));
  assert.ok(text.includes("₦450,000.00 arrived."));
});

test("optional emails say how to turn them off; service emails don't", () => {
  assert.ok(layout({ name: "A", title: "t", body: "b", kind: "optional" }).html.includes("turn them off"));
  assert.ok(!layout({ name: "A", title: "t", body: "b", kind: "service" }).html.includes("turn them off"));
});

test("receipt rows appear in the email", () => {
  const { html, text } = layout({ name: "A", title: "Transfer sent", body: "b", kind: "optional", rows: [["Amount", "₦5,000.00"], ["Status", "Successful"]] });
  assert.ok(html.includes("₦5,000.00") && html.includes("Successful"));
  assert.ok(text.includes("Amount: ₦5,000.00"));
});

test("last month is worked out in Lagos time, across a year change", () => {
  assert.equal(lastMonth(new Date("2026-12-13T10:00:00Z")), "2026-11");
  assert.equal(lastMonth(new Date("2027-01-05T10:00:00Z")), "2026-12");
  // 23:30 UTC on 31 Dec is already 1 Jan in Lagos, so "last month" is December
  assert.equal(lastMonth(new Date("2026-12-31T23:30:00Z")), "2026-12");
});
