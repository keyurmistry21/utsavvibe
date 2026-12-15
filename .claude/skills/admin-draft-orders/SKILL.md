---
name: admin-draft-orders
description: Admin Draft orders and payment links in UtsavVibe (create order for a customer, custom items, price/shipping/discount overrides, Stripe payment link, mark paid, convert to open order). Use when changing DraftEditor or routes/drafts.ts.
---

## Where things live
- API `backend/src/routes/drafts.ts` at `/api/admin/drafts` (read `orders.view|orders.create`, write `orders.manage|orders.create`). Payment link logic in `backend/src/checkout.ts`.
- UI `components/admin/DraftEditor.tsx` (routes `/admin/orders/new`, `/[id]/edit`), `CustomerPicker.tsx`, `ProductPicker.tsx`, `NewCustomerSheet.tsx`, `AddressModal.tsx`.

## Rules
- Draft = `Order.status = "draft"`, hidden from Orders unless `?status=draft`. Live totals from `POST /drafts/quote`.
- Admin may override unit price, shipping, discount. Custom items have no `variantId`; `OrderItem.taxable/physical/weightG` drive tax, shipping (nothing physical ships free) and package weight.
- Payment link = Stripe Checkout Session, discount as one-off coupon, 24h expiry. `mark-paid` (cash/bank) checks stock, decrements, calls `allocateSale`. `create-order` makes it open with payment pending.
- Customer `taxExempt` makes tax 0. Drafts reference `customerId`.
- Gift card products are rejected in drafts (not built).
- Market/location limits apply to creation and quotes (`assertMarketAllowed`).
- "New customer" renders in place of the draft editor: return early after all hooks so state survives.
- Validation uses `useValidation` (see skill `frontend`).
