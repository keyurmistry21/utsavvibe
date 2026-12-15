---
name: store-catalog
description: UtsavVibe storefront catalog: market home, collections, product page (gallery, variants, add to cart, quick view, filters), search. Use when changing /[market], collections, products, search or ProductGrid.
---

- Pages `frontend/src/app/[market]/{page,collections,products/[handle],search}`; server components fetch via `lib/store.ts` (revalidate 60s; fills missing fields because Next can serve older cached shapes). Add `generateMetadata` to every new page.
- Components `components/store/`: `ProductGrid`, `FilteredGrid` (`?tag=`, `?size=`), `QuickView`, `Gallery`, `PdpImage`, `AddToCart`, `ProductArt` (gradient fallback), `HeroSlider`, `HomeSections`, `SoldBadge`, `ProductShare`.
- API `routes/store.ts`: `GET /markets/:code/products|collections/:handle|products/:handle`; returns only active products sold in that market; hidden collections 404.
- Product page uses `pdx-*` classes in `theme.css` (3D tilt gallery, variant chips, quantity, fly-to-cart, sticky mobile add bar). Per-variant images switch the gallery (`lib/variantImages.ts`). `?variant=<id>` highlights the scanned variant. Live stock via `lib/liveStock.ts`.
- Listing/filter settings come from admin Preferences (`lib/productListings.ts`, `productFilters.ts`).
- Description HTML is rendered with `dangerouslySetInnerHTML`: only safe because the API sanitizes on save.
- Prices come from the server, never computed client side. Money via `money()` in `lib/api.ts`.
- Use `Select.tsx` (custom) not native `<select>`; inside `.store` it takes storefront colours.
