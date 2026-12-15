---
name: admin-product-codes-labels-import
description: UtsavVibe SKU/barcode/QR generation, stock scan, bulk label printing, and Shopify product CSV import. Use when touching lib/codes.ts, CodePreview, PrintLabels, StockScan, ShopifyImport, /p/<code> or shopifyImport.ts.
---

## Codes (`frontend/src/lib/codes.ts`)
`makeSku` (UV-NAME-OPTION), `makeEan13` (prefix 2), `barcodeError` (GS1 check digit for 8/12/13/14 digit), `ean13Svg`. Generate checks sibling variants and `POST /products/codes/taken`. QR holds URL `<base>/p/<code>` (`productQrUrl`), base from `useQrBase()` (Preferences `publicUrl`, else origin; warn on localhost). Never put bare SKU in QR.
- `/p/[code]` page -> `GET /api/store/lookup/:code` (ACTIVE products only) -> redirect to product with `?variant=`.
- `PUT /products/variants/:id/qr` toggles `qrActive`; POS refuses inactive.

## Labels
`PrintLabels.tsx` at `/admin/products/labels` (`?ids=`): label stocks 50x25, 70x40, A4 21-up/65-up with used slots. Prints via `window.print()`, `@page` injected, `.noprint` hides controls. Don't name anything `.lbl` (print preview) — sidebar text is `.navlbl`.

## Scan
`StockScan.tsx` at `/admin/products/scan`, API `POST /products/stock/scan`, logged to StockMovement.

## Shopify import
`backend/src/shopifyImport.ts` + `ShopifyImport.tsx` (`/admin/products/import`). CSV sent as `text/csv` (not through `api()`): `POST /products/import/preview` returns token (kept 1h in memory), then `POST /products/import` max 15 handles per call (UI uses 10). Existing handles skipped, duplicate SKUs blanked with warning, images only from Shopify CDN hosts (allow-list, DNS private-IP check, no redirects, 12MB cap). Not imported: customers/orders/collections.
