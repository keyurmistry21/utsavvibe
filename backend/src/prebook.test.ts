import { test } from "node:test";
import assert from "node:assert/strict";
import { prebookAmounts } from "./prebook.js";

const rules = [{ market: "CA", locationId: "A", enabled: true, percent: 25 },
  { market: "CA", locationId: "B", enabled: false, percent: 10 }];
const line = { giftCard: false, unitPrice: 1000, quantity: 1 };
test("single store fallback, rounding and disabled locations", () => {
  assert.equal(prebookAmounts(1010, [line], rules, "A").dueNow, 253);
  assert.equal(prebookAmounts(1010, [line], rules, "B").dueNow, 1010);
  assert.equal(prebookAmounts(1010, [line], []).prebook, false);
  assert.equal(prebookAmounts(1010, [{ ...line, giftCard: true }], rules, "A").dueNow, 1010);
});
test("mixed locations share the final total by merchandise value", () => {
  const lines = [{ ...line, pricingLocationId: "A", quantity: 2 }, { ...line, pricingLocationId: "B" }];
  assert.equal(prebookAmounts(3300, lines, rules).dueNow, 1650);
  assert.equal(prebookAmounts(3300, lines, rules.map(r => ({ ...r, enabled: true }))).dueNow, 660);
});
