---
name: admin-collections
description: Admin Collections in UtsavVibe, manual and automated (rule-based) with live preview. Use when changing Collections.tsx or routes/collections.ts.
---

- API `backend/src/routes/collections.ts` at `/api/admin/collections`: read `products.view`, write `products.manage`.
- UI `components/admin/Collections.tsx` (`/admin/collections`), `ProductPicker.tsx`.
- `kind` manual: `CollectionProduct` rows with `position` (add-products modal, reorder). Automated: `rules` JSON `{match, conditions:[{field: tag|vendor|type|title, op: is|contains, value}]}` evaluated in memory by `collectionProductIds`; empty rule list matches nothing.
- `POST /collections/preview` powers the debounced live preview.
- Product save syncs manual collections (`GET /products/options/meta` feeds pickers).
- Storefront endpoint returns only active products sold in that market; hidden collections 404. Not built: collection images.
