import { test } from "node:test";
import assert from "node:assert/strict";
import { advanceFields, advanceInput } from "./draftAdvance.js";

const payment = { amount: 2500, expectedTotal: 10000, currency: "CAD", method: "cash" };
const order = { total: 10000, currency: "CAD", tags: '["pickup"]' };
test("advance records the amount received and preserves existing order tags", () => {
  const fields = advanceFields(order, advanceInput.parse(payment));
  assert.equal(fields.manualPaidAmount, 2500);
  assert.equal(fields.paymentStatus, "pending");
  assert.equal(fields.status, "open");
  assert.equal(fields.stripeSessionId, null);
  assert.deepEqual(JSON.parse(fields.tags), ["pickup", "pre-booking"]);
});
test("invalid amounts, changed totals and currency changes cannot be recorded", () => {
  for (const amount of [-1, 0, 1.5, 10000, 10001]) assert.equal(advanceInput.safeParse({ ...payment, amount }).success, false);
  for (const change of [{ total: 9999 }, { currency: "USD" }])
    assert.throws(() => advanceFields({ ...order, ...change }, advanceInput.parse(payment)));
});
