import { test } from "node:test";
import assert from "node:assert/strict";
import { friendDiscount } from "./referrals.js";

test("referral minimum, rounding and cap in minor currency units", () => {
  const custom = { minimum: 3000, maximum: 700, reward: 400 };
  assert.equal(friendDiscount(2999, custom, 15), 0);
  assert.equal(friendDiscount(3000, custom, 15), 450);
  assert.equal(friendDiscount(5000, custom, 15), 700);
  assert.equal(friendDiscount(4999), 0);
  assert.equal(friendDiscount(5000), 500);
  assert.equal(friendDiscount(5055), 506);
  assert.equal(friendDiscount(10000), 1000);
  assert.equal(friendDiscount(99999), 1000);
});
