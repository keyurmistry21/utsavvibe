---
name: admin-shipping-labels
description: Admin carrier postage on orders in UtsavVibe via Shippo: rates, buy label, void, tracking, ship-from. Use when changing ShippingLabel.tsx, shippo.ts or routes/shippingLabels.ts.
---

- API `routes/shippingLabels.ts` under `/api/admin/orders` (`orders.manage`): `GET /:id/shipping`, `POST /:id/shipping/rates|buy|void`. Client `backend/src/shippo.ts` (`SHIPPO_API_KEY`; `SHIPPO_API_URL` for a local fake).
- UI `ShippingLabel.tsx` (card on order page), `lib/carriers.ts` (carrier list + tracking URL templates).
- Never buys automatically: explicit "Buy label" with confirm naming the price. Server claims `labelId = "buying"` first so a double click can't buy twice. Postage is charged to the Shippo account, never a card typed here.
- Only paid, non-draft, non-cancelled orders with physical items. Different destination country from ship-from builds a customs declaration.
- Link label URL only if https. Shows "not switched on" without the key.
- Ship-from = default location (`shipFromAddress()`). EasyPost not built. Verified against a fake only: test one real label with a Shippo test token.
