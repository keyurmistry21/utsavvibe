---
name: admin-expenses
description: Admin Expenses in UtsavVibe: staff log purchases in their market's currency; CSV export; feeds profit. Use when changing Expenses.tsx or routes/expenses.ts.
---

- API `routes/expenses.ts` (`/api/admin/expenses`; `expenses.view|manage`; Fulfilment role has manage): `meta`, list, `export`, create, update, delete. UI `Expenses.tsx` (`/admin/expenses`).
- Amount in minor units; currency must be a market currency; no future dates. Currency = staff member's working market.
- `AdminUser.allowedMarkets` limits list/edit/delete to allowed currencies. Admins decide which markets each person may transact in (Users screen).
- Edits and deletes go to the audit log.
- Working market: `AdminUser.preferredMarket` via `PUT /api/auth/preferences`; UI `lib/adminMarket.tsx`, sidebar "Working in" (restricted staff get no "All markets").
