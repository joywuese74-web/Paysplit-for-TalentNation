const test = require("node:test");
const assert = require("node:assert");
const { namesMatch } = require("../src/core/nameMatch");

const id = { firstName: "Wuese", middleName: "Joy", lastName: "Ayande" };

test("same name matches", () => {
  assert.strictEqual(namesMatch({ firstName: "Wuese", lastName: "Ayande" }, id), true);
});

test("capitals and extra spaces do not matter", () => {
  assert.strictEqual(namesMatch({ firstName: "  WUESE ", lastName: "ayande" }, id), true);
});

test("first and last name swapped still matches", () => {
  assert.strictEqual(namesMatch({ firstName: "Ayande", lastName: "Wuese" }, id), true);
});

test("using the middle name as first name matches", () => {
  assert.strictEqual(namesMatch({ firstName: "Joy", lastName: "Ayande" }, id), true);
});

test("a different last name does not match", () => {
  assert.strictEqual(namesMatch({ firstName: "Wuese", lastName: "Okafor" }, id), false);
});

test("hyphenated names are split into words", () => {
  const hyphen = { firstName: "Ada", middleName: "", lastName: "Obi-Eze" };
  assert.strictEqual(namesMatch({ firstName: "Ada", lastName: "Obi Eze" }, hyphen), true);
});

test("empty names never match", () => {
  assert.strictEqual(namesMatch({ firstName: "", lastName: "" }, id), false);
});
