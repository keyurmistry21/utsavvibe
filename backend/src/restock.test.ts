import { test } from "node:test";
import assert from "node:assert/strict";
import { restockCsv, restockInput, restockQuery, requestFilters } from "./restock.js";

test("CSV exports all batches, escapes fields and keeps headers for empty results", async () => {
  const row = { id: "1", createdAt: new Date("2026-12-01"), productName: 'Red, "Large"', variantId: "v1",
    email: "a@example.com", phone: "+14165550100", market: "CA", locationId: null, locationName: null,
    country: "CA", region: "ON", city: "Toronto" };
  let csv = "";
  for await (const part of restockCsv(async after => !after ? [row] : after === "1" ? [{ ...row, id: "2", city: "Ottawa" }] : [])) csv += part;
  assert.equal(csv.trim().split("\r\n").length, 3);
  assert.ok(csv.includes('"Red, ""Large"""'));
  assert.ok(csv.includes("'+" + "14165550100"));
  assert.ok(csv.includes("Ottawa"));
  let empty = "";
  for await (const part of restockCsv(async () => [])) empty += part;
  assert.equal(empty, csv.split("\r\n")[0] + "\r\n");
});

const request = { market: "ca", variantId: "1", phone: "+1 (416) 555-0100", email: "User@example.com" };
test("restock contacts are required, normalized and validated", () => {
  assert.equal(restockInput.parse(request).market, "CA");
  for (const patch of [{ phone: "" }, { email: "invalid" }, { phone: "123" }, { variantId: "" }])
    assert.equal(restockInput.safeParse({ ...request, ...patch }).success, false);
});
test("restock filters combine store, market, search and a half-open date range", () => {
  const filter = requestFilters(restockQuery.parse({ market: "CA", location: "s1", q: "red", from: "2026-12-01T00:00:00Z", until: "2026-12-02T00:00:00Z" }));
  assert.equal(filter.locationId, "s1");
  assert.equal(filter.market, "CA");
  assert.deepEqual(filter.createdAt, { gte: new Date("2026-12-01"), lt: new Date("2026-12-02") });
  assert.deepEqual(filter.OR?.[0], { productName: { contains: "red" } });
});
