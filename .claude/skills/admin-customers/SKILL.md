---
name: admin-customers
description: Admin Customers in UtsavVibe: list with filters/columns, details and purchase history, new customer, CSV import/export (Shopify format). Use when changing Customers.tsx, CustomerDetails, ImportCustomers or routes/customers.ts.
---

- API `backend/src/routes/customers.ts` (`/api/admin/customers`; read `customers.view` or orders.manage/create; write `customers.manage|create`; export `customers.export`).
- UI `Customers.tsx` (`COLS` array: add one entry to add a column; view saved in localStorage `customers.view.v1`), `ColumnsMenu.tsx`, `CustomerDetails.tsx`, `NewCustomerSheet.tsx`, `ImportCustomers.tsx` + `lib/csv.ts`.
- Email optional (phone-only allowed, at least one required). `address` JSON = default delivery address. `taxExempt` zeroes draft tax. `acceptsEmail/acceptsSms` gate campaigns.
- `customerRows` builds one row per customer; spend is per currency so no sort by amount.
- Export prefixes `= + - @` cells with `'`; import strips it, upserts by email, skips bad rows with reasons, max 1000 rows per request (UI sends 500).
- Seller (`ownOrdersOnly`) sees only customers they created (`Customer.createdById`).
- `/customers/search?q&limit&offset` pages the picker. Paging 50 per page.
