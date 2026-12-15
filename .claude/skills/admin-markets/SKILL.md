---
name: admin-markets
description: Admin Markets in UtsavVibe (UK/US/CA): currency, countries, tax rate/inclusive, regions (states/provinces with tax parts), shipping rates. Use when changing Markets.tsx, money.ts or routes/markets.ts.
---

- API `routes/markets.ts` (`/api/admin/markets`; GET open to signed-in staff but lists only allowed markets; write `markets.manage`; edits outside the person's markets are 403). UI `Markets.tsx` (`/admin/markets?new=1`), `MarketPicker.tsx`, `MarketAccess.tsx`.
- Pricing lives in `backend/src/money.ts`: `computeTax`, `computeTotal`, `pickShipping`, `taxRateFor(market, region)` (region beats market default), `taxBreakdownFor` (largest-remainder so parts add up). Tax in bps; inclusive or exclusive.
- `MarketRegion.components` JSON `[{name,bps}]` gives GST/PST/HST/QST parts. One-click US states / CA provinces button seeds regions.
- Checkout requires a region when the market has regions. `ProductMarket.regions` null = whole market.
- Quote and checkout both use `priceCart` (`routes/store.ts`): change once there.
- Never sum amounts across currencies.
