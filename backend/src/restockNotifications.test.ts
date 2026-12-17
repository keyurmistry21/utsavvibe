import test from "node:test";
import assert from "node:assert/strict";
import { restockEmail, restockValues } from "./restockNotifications.js";
import { defaultWhatsAppTemplates, renderWhatsAppTemplate } from "../../shared/whatsappTemplates.js";
import { restockWhatsAppInput, whatsAppTemplateInput } from "./orderWhatsAppTemplates.js";

const row = { email: "guest@example.test", phone: "+14165550142", market: "CA", locationName: null, productName: "Scarf & Shawl <Blue>" };

test("restock HTML escapes product details and greets matching customers", () => {
  const email = restockEmail({ subject: "{{product.name}}", body: "<p>{{customer.greeting}} <strong>{{product.name}}</strong></p>" }, restockValues(row, "Avery Patel"));
  assert.equal(email.subject, row.productName);
  assert.match(email.html, /Hi Avery,/);
  assert.ok(email.html.includes("<strong>Scarf &amp; Shawl &lt;Blue&gt;</strong>"));
  assert.ok(!email.html.includes("<Blue>"));
});

test("guest email and WhatsApp use a fallback and the requested variant", () => {
  const values = restockValues(row);
  const template = defaultWhatsAppTemplates.find(t => t.id === "restock")!;
  assert.ok(restockWhatsAppInput.safeParse(template).success);
  assert.ok(!whatsAppTemplateInput.safeParse(template).success);
  assert.ok(!restockWhatsAppInput.safeParse({ ...template, body: "{{order.number}}" }).success);
  const text = renderWhatsAppTemplate(template.body, { ...values, "order.number": "", "pickup.at_location": "", "pickup.booking_link": "" });
  assert.ok(text.startsWith("Hi there, " + row.productName));
  assert.equal(restockEmail({ subject: "Update", body: "{{customer.greeting}} {{product.name}}" }, values).text, "Hi there, " + row.productName);
});

import { restockBatches, restockLimit } from "../../shared/restock.js";

test("bulk batches cover 1000 requests and partial pages exactly once", () => {
  assert.equal(restockLimit, 1000);
  for (const count of [1, 999, restockLimit]) {
    const ids = Array.from({ length: count }, (_, i) => String(i));
    for (const size of [10, 100]) {
      const batches = [...restockBatches(ids, size)];
      assert.equal(batches.length, Math.ceil(count / size));
      assert.deepEqual(batches.flat(), ids);
    }
  }
});
