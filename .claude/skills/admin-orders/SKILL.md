---
name: admin-orders
description: Admin Orders feature of UtsavVibe: order list/detail, fulfilment and tracking, refunds, mark paid, customer emails (reminder/pickup/delivered/invoice PDF), CSV export, fraud flags. Use when changing anything under /admin/orders or routes/orders.ts.
---

Read `backend/CLAUDE.md` (Regions, drafts, shipping; refunds; Email) and `frontend/CLAUDE.md` (Orders, drafts, labels) first.

## Where things live
- API `backend/src/routes/orders.ts` at `/api/admin/orders`, guard read `orders.view`, write `orders.manage`. Extra perms: `orders.cancel`, `orders.refund`, `orders.export`.
- UI `components/admin/Orders.tsx` (tabs incl. Drafts, location filter, stats strip), `OrderDetail.tsx`, `RefundCard.tsx`, `NoticeModal.tsx`, `OrderEmails.tsx`, `Label.tsx` (4x6 label, `?type=slip`). Pages `app/admin/orders/{page,[id],new}`.
- Emails/invoice: `backend/src/notices.ts` (email "Clean and centred", pdfkit invoice "Classic"), `orderEmails.ts`, `emails.ts`. Logged in `EmailLog`; a second send needs "send again".

## Rules
- Scope every order query with `orderLimits(req)`, `ownOrdersId(req)`, `requirePerm`; param `orderScopeParam` 404s invisible orders. Seller role (`ownOrdersOnly`) sees only own orders.
- Fulfilling needs `paymentStatus = paid`. Paid orders cannot be edited; only open unpaid orders add/remove items and `mark-paid`.
- Refund = `POST /orders/:id/refund {amount, reason, restock[]}`. Stripe-paid refunds go through Stripe with an idempotency key; others recorded manually (`OrderRefund`). Restock goes to the order's location.
- Cancelling must release gift card reservations and discount uses.
- `Order.riskLevel/riskNote` drive banners; confirm before fulfilling high risk.
- Tax lines come from `order.taxBreakdown`; store on email/invoice = order's own location, else market's, else default.
- CSV export: prefix cells starting `= + - @` with `'`.
- Money is integer minor units; never sum across currencies.

## Verify
`npm run typecheck`; test allowed and 403 cases; load `/admin/orders` and an order page; check a 390px width.
