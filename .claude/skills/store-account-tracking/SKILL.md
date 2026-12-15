---
name: store-account-tracking
description: UtsavVibe customer accounts (email code sign-in), order history, and order tracking page. Use when changing Account.tsx, TrackOrder.tsx, routes/account.ts or /api/store/order-status.
---

- UI `components/store/{Account,TrackOrder}.tsx`; pages `[market]/account`, `[market]/track-order`.
- API `routes/account.ts` (`/api/store/account`): `request-code`, `verify`, `me` (GET/PUT), `orders`, `logout`. 6-digit code hashed with HMAC, 5 tries, 10 min expiry, 30-day `uv_cust` cookie, only a token hash stored.
- `POST /api/store/order-status` (order number + email) powers tracking; rate limited 20/10min. Don't leak whether an email exists.
- Staff have a separate sign-in (`uv_session`); the storefront customer cookie never grants admin.
