const { test } = require("node:test");          // Node's built-in test tool
const assert = require("node:assert/strict");   // checks: "is this equal to that?"
const { runSplit } = require("../src/core/splitEngine");

// Small helper so each test can create rules quickly
const rule = (id, method, value, priority, createdAt = "2026-12-01") =>
  ({ id, method, value, priority, createdAt });

test("PRD example: ₦200,000 salary, Emergency is skipped, ₦30,000 remains", () => {
  const result = runSplit(20000000, [
    rule("rent", "fixed", 8000000, 1),
    rule("savings", "percent", 2000, 2),
    rule("mum", "fixed", 5000000, 3),
    rule("emergency", "percent", 2000, 4),
  ]);
  assert.equal(result.totalAllocated, 17000000);
  assert.equal(result.remaining, 3000000);
  assert.equal(result.status, "partially_completed");
  assert.equal(result.allocations[3].status, "skipped");
});

test("percentages are taken from the ORIGINAL salary, not what is left", () => {
  const result = runSplit(10000000, [
    rule("big", "fixed", 5000000, 1),     // leaves ₦50,000
    rule("pct", "percent", 1000, 2),      // 10% of ₦100,000 = ₦10,000 (not 10% of ₦50,000)
  ]);
  assert.equal(result.allocations[1].actual, 1000000);
});

test("equal priority: the older rule runs first", () => {
  const result = runSplit(1000000, [
    rule("newer", "fixed", 1000000, 1, "2026-12-05"),
    rule("older", "fixed", 1000000, 1, "2026-12-01"),
  ]);
  assert.equal(result.allocations[0].ruleId, "older");
  assert.equal(result.allocations[0].status, "allocated");
  assert.equal(result.allocations[1].status, "skipped");
});

test("rounding goes DOWN, so we never give out more than we have", () => {
  const result = runSplit(100001, [rule("third", "percent", 3333, 1)]);
  assert.equal(result.allocations[0].actual, 33330);  // 33330.33 rounds down to 33330
  assert.ok(result.totalAllocated <= 100001);
});

test("all rules fit: status is successful", () => {
  const result = runSplit(10000000, [rule("a", "fixed", 4000000, 1), rule("b", "percent", 5000, 2)]);
  assert.equal(result.status, "successful");
  assert.equal(result.remaining, 1000000);
});

test("nothing fits: status is failed and the whole salary remains", () => {
  const result = runSplit(1000000, [rule("huge", "fixed", 5000000, 1)]);
  assert.equal(result.status, "failed");
  assert.equal(result.remaining, 1000000);
});

test("refuses a bad salary instead of guessing", () => {
  assert.throws(() => runSplit(-500, []));
  assert.throws(() => runSplit(100.5, []));   // half a kobo is not allowed
});

test("no active rules: status is no_active_rules (not 'failed') and the salary stays", () => {
  const result = runSplit(20000000, []);
  assert.equal(result.status, "no_active_rules");
  assert.equal(result.remaining, 20000000);
});