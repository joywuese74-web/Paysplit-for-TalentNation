const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validateEntry, makeTransfer, balanceOf } = require("../src/core/ledger");

test("a transfer creates two lines that add up to zero", () => {
  const entry = makeTransfer({
    reference: "alloc-001", type: "wallet_allocation",
    fromAccountId: "salary", toAccountId: "rent", amountKobo: 8000000,
  });
  assert.equal(entry.lines.length, 2);
  assert.equal(entry.lines[0].amountKobo + entry.lines[1].amountKobo, 0);
});

test("an unbalanced entry is refused", () => {
  assert.throws(() => validateEntry({
    reference: "bad-001",
    lines: [
      { accountId: "salary", amountKobo: -8000000 },
      { accountId: "rent",   amountKobo:  9000000 },   // ₦10,000 created from nowhere!
    ],
  }), /does not balance/);
});

test("an entry with only one line is refused", () => {
  assert.throws(() => validateEntry({
    reference: "bad-002",
    lines: [{ accountId: "rent", amountKobo: 8000000 }],
  }));
});

test("decimal or zero amounts are refused", () => {
  assert.throws(() => makeTransfer({ reference: "x", fromAccountId: "a", toAccountId: "b", amountKobo: 100.5 }));
  assert.throws(() => makeTransfer({ reference: "y", fromAccountId: "a", toAccountId: "b", amountKobo: 0 }));
});

test("balances are calculated from the lines: salary in, then a rent allocation", () => {
  const salaryIn = makeTransfer({
    reference: "salary-001", type: "salary_in",
    fromAccountId: "external_in", toAccountId: "salary", amountKobo: 20000000,
  });
  const toRent = makeTransfer({
    reference: "alloc-001", type: "wallet_allocation",
    fromAccountId: "salary", toAccountId: "rent", amountKobo: 8000000,
  });
  const allLines = [...salaryIn.lines, ...toRent.lines];

  assert.equal(balanceOf(allLines, "salary"), 12000000);       // ₦120,000 left
  assert.equal(balanceOf(allLines, "rent"), 8000000);          // ₦80,000
  assert.equal(balanceOf(allLines, "external_in"), -20000000); // came from outside

  // Across ALL accounts, the total is always zero: nothing created, nothing lost
  const grandTotal = allLines.reduce((sum, l) => sum + l.amountKobo, 0);
  assert.equal(grandTotal, 0);
});