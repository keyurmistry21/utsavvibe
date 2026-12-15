---
name: admin-discounts
description: Admin Discount codes in UtsavVibe (percent, fixed, free shipping, buy X get Y). Use when changing Discounts.tsx, discounts.ts or routes/discounts.ts.
---

- API `routes/discounts.ts` (`/api/admin/discounts`; read `marketing.view|integrations.manage`, write `integrations.manage`). Logic `backend/src/discounts.ts`. UI `Discounts.tsx`.
- Kinds `percent | fixed | free_shipping | buy_x_get_y` (`buyQty`, `getQty`, `getPercent`, optional `productId`; cheapest eligible units discounted).
- `discountFor` validates window, usage limit, minimum, currency. `takeUse` is atomic; `releaseDiscount` returns a use when Stripe fails or checkout expires.
- Applied once in `priceCart` (`routes/store.ts`); Stripe Tax is skipped when a code reduces price. `/store/quote` returns `discount`, `discountCode`.
- Fixed amounts are in one currency: never apply across markets.
