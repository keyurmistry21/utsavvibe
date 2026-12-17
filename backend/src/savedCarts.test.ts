import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSecret } from "./secrets.js";
import { cartMessage, remind } from "./savedCarts.js";

const cart = {
  id: "test", owner: "private", market: "CA", currency: "CAD", customerId: null, locationId: null,
  name: "Sam <Smith>", phone: null, email: null, updatedAt: new Date(0), emailAt: null, whatsappAt: null,
  items: JSON.stringify([{ title: "Blue <Scarf>", quantity: 2, unitPrice: 1499, variantId: "v" }]),
};
const config = { enabled: false, hours: 72, subject: "Hello {{customer.first_name}}", email: "<p>{{customer.name}}</p>", whatsapp: "{{product.name}}" };

test("saved cart messages escape HTML and include a recovery link without private contact data", async () => {
  process.env.APP_SECRET = "test-only";
  process.env.STOREFRONT_URL = "https://shop.example.test";
  await loadSecret();
  const message = cartMessage(cart, config);
  assert.equal(message.subject, "Hello Sam");
  assert.match(message.html, /Sam &lt;Smith&gt;/);
  assert.match(message.html, /Blue &lt;Scarf&gt; - CAD 29.98/);
  assert.match(message.html, /Unsubscribe/);
  assert.match(message.whatsapp, /Blue <Scarf>\n\nhttps:\/\/shop.example.test\/ca\/cart\?recover=saved-test\./);
  assert.ok(!message.whatsapp.includes(cart.owner));
});

test("missing consent and already processed channels are skipped before any delivery", async () => {
  for (const channel of ["email", "whatsapp"] as const) {
    assert.equal((await remind(cart, channel, config)).status, "Skipped");
    assert.equal((await remind({ ...cart, email: "test@example.invalid", phone: "+14165550100",
      emailAt: new Date(), whatsappAt: new Date() }, channel, config)).status, "Skipped");
  }
});
