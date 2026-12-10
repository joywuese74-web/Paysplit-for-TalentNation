const { test } = require("node:test");
const assert = require("node:assert/strict");
const { nextExpectedDate } = require("../src/core/dates");

test("salary day later this month: this month", () => {
  assert.equal(nextExpectedDate(25, new Date("2026-12-10T10:00:00Z")), "2026-12-25");
});

test("salary day already passed: next month (and next year in December)", () => {
  assert.equal(nextExpectedDate(5, new Date("2026-12-10T10:00:00Z")), "2027-01-05");
});

test("day 31 in February becomes the last day of February", () => {
  assert.equal(nextExpectedDate(31, new Date("2027-02-01T10:00:00Z")), "2027-02-28");
});

test("uses LAGOS time: 23:30 UTC on Dec 31 is already Jan 1 in Lagos", () => {
  assert.equal(nextExpectedDate(1, new Date("2026-12-31T23:30:00Z")), "2027-01-01");
});

test("invalid day gives null instead of a wrong date", () => {
  assert.equal(nextExpectedDate(0), null);
  assert.equal(nextExpectedDate(32), null);
});