---
name: admin-products
description: Admin Products in UtsavVibe: list, editor, variants, per-market prices, images, duplicate, bulk actions, tags/collection pickers, bulk Prices by market, gift card products. Use when changing ProductList/ProductEditor or routes/products.ts.
---

Read `frontend/CLAUDE.md` sections Product pages, Product images, Variant editor, Rich text.

## Where things live
- API `backend/src/routes/products.ts` (`/api/admin/products`; read `products.view` (also orders.manage/create), write `products.manage`, delete `products.delete`, export `products.export`).
- UI `ProductList.tsx`, `ProductEditor.tsx`, `ImageManager.tsx`, `PickList.tsx`, `PriceList.tsx` (`/admin/products/prices`), `RichTextEditor.tsx`. Pages `app/admin/products/{page,new,[id],edit,prices}`.
- Helpers: `stock.ts`, `html.ts`, `images.ts`, `storage.ts`.

## Rules
- Prices are set per variant per market; no compare-at price. Market-limited staff: `confineToMarkets` keeps stored values for other markets.
- Flags: `trackInventory/continueSelling` (`canSell`, `shouldDecrement`), `chargeTax`, `physical`. `isGiftCard` forces physical/tax/stock off.
- Description is sanitized with `sanitizeDescription` on every save; client mirror is `lib/cleanHtml.ts`. Keep both allow-lists in sync.
- Handle unique (`freeHandle`); SKU unique case-insensitive; keep error wording `SKU`, `URL handle`.
- Options use `syncVariants`: never replace with plain regenerate (existing variants keep data).
- Variants are `.vcard` cards, not a wide table.
- Images: raw body upload to `/:id/images`; new files wait as pending until first save; sharp re-encode, EXIF stripped, HEIC converted in `images.ts`.
- Stock edited per location via dropdown; changes logged to `StockMovement`. Duplicate = draft copy without stock/SKUs. Unsaved-changes warning is in `unsaved.tsx`.
- `GET /products` (full array) still feeds draft picker; admin list uses `/list`, `/stats`, `/export`, `POST /bulk`.
