---
name: admin-inventory
description: Admin Inventory in UtsavVibe: per-location stock, assign/adjust, transfers, stock history with restore, low-stock emails. Use when changing Inventory.tsx, routes/inventory.ts, stock.ts or locations stock logic.
---

- API `backend/src/routes/inventory.ts` (`/api/admin/inventory`, read `products.view`, write `products.manage`): list, `adjust`, `assign`, `assign-all`, `history` + `history/:id/restore`, `transfers` (create -> `in_transit` -> `received`/`cancelled`; units leave source on create).
- UI `components/admin/Inventory.tsx` (`/admin/inventory`), tabs incl. History; inline stock set; product links.
- Model: `InventoryLevel` (per market) is the sellable pool; `LocationStock` splits it by `Location`. Invariant: market level >= sum of its locations; remainder is "unassigned". Each location has `marketId` and `regionCode`; UI shows Market -> Region -> Location.
- `stock.ts`: `adjustLocationStock`, `allocateSale` (sale location first, then most stock), refunds restock to order's location. Webhook, `mark-paid`, POS all call `allocateSale`.
- `AdminUser.allowedLocations` limits view/moves (`locationScope`, `assertLocationAllowed`); never self-editable.
- Every change logs `StockMovement`.
- `lowStock.ts` emails owners once when tracked item crosses 5 units.
- Checkout holds units of other unpaid checkouts for 30 min (`reservedUnits`).
