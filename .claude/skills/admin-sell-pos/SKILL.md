---
name: admin-sell-pos
description: Admin in-store selling (Sell/POS) in UtsavVibe: QR/barcode basket, card via payment QR or Stripe Terminal, cash, offline till. Use when changing Sell.tsx, routes/pos.ts, terminal.ts or offlinePos.ts.
---

- API `routes/pos.ts` (`/api/admin/pos`, `orders.manage|create`): `GET /lookup`, `POST /sale`, `GET /sale/:id` (poll), `POST /sale/:id/cancel`, `GET /catalog`. `routes/terminal.ts` (`/api/admin/terminal`): connection token, payment-intent, `confirm`, `cancel`.
- UI `Sell.tsx` (`/admin/sell[/<code>]`), `lib/offlinePos.ts`, `public/pos-sw.js`.
- Prices, tax, stock decided server side. Card = pending draft + 60 min Stripe link; cash = paid and fulfilled at once, stock taken under `SELECT ... FOR UPDATE`.
- Orders carry `channel` (`online|in_store`), `salespersonId/Name`, `locationId/Name`. Webhook marks paid in-store orders `fulfilled`.
- `clientRef` unique on `Order`: retried/double-synced offline sale returns the existing order. Cash queues offline; card needs internet.
- `settlePaidOrder` (in `routes/store.ts`) is the one "now paid" path for webhook and Terminal.
- Terminal and SMS need env keys; not tested live.
- Respect `allowedLocations`; refuse variants with `qrActive=false`.
