import assert from "node:assert/strict";
import test from "node:test";
import { shopifyOrders } from "./routes/existingOrders.js";
import { announcementEmail } from "./announcement.js";

test("Shopify lines group by order and preserve the buyer and quoted products", () => {
  const rows = shopifyOrders([
    "\uFEFFName,Created at,Financial Status,Billing Name,Email,Shipping Phone,Shipping Country,Lineitem name,Lineitem quantity,Accepts Marketing",
    `#101,2026-02-01,paid,"Patel, Avery",a@example.test,'+14165550142,CA,"Silk, blue",2,Yes`,
    "#101,,,,,,,Scarf,1,",
    "#102,2026-02-02,pending,,,,,Bag,1,No",
  ].join("\r\n"));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, "Patel, Avery");
  assert.equal(rows[0].products, "2 x Silk, blue, 1 x Scarf");
  assert.equal(rows[0].marketing, "yes");
  assert.equal(rows[0].phone, "+14165550142");
  assert.equal(rows[1].payment, "pending");
  assert.deepEqual(shopifyOrders("Name,Email\nA,a@example.test"), []);
});

test("announcements escape imported HTML and handle guests", () => {
  const template = { subject: "Hello {{customer.first_name}}", body: "<p>{{customer.name}} {{order.number}}</p>" };
  const mail = announcementEmail(template, { name: "<script>alert(1)</script>", number: "#101" });
  assert.doesNotMatch(mail.html, /<script>/);
  assert.match(mail.text, /#101/);
  assert.equal(announcementEmail(template, { name: "", number: "#102" }).subject, "Hello there");
});

test("customer order sheet without payment columns preserves US billing data", () => {
  const rows = shopifyOrders([
    "Name,Email,Created at,Lineitem name,Billing Name,Billing Street,Billing City,Billing Zip,Tags,Phone,Billing Province Name,Country,Year,Repeat Customer",
    "#101,a@example.test,6/22/2026 2:13,Scarf,Avery,Main St,Edison,'08817,auto-usa,2015550123,New Jersey,USA,2026,New Customer",
    "#101,,6/22/2026 2:13,Hat,Avery,,,,auto-usa,,,USA,2026,New Customer",
  ].join("\r\n"));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].placed, "2026-06-22 02:13:00");
  assert.equal(rows[0].products, "Scarf, Hat");
  assert.equal(rows[0].zip, "08817");
  assert.equal(rows[0].country, "US");
  assert.equal(rows[0].customerType, "New Customer");
  assert.equal(rows[0].payment, "");
  assert.equal(rows[0].marketing, "");
});
