---
name: store-theme-styling
description: UtsavVibe storefront theme and CSS conventions (ported Shopify theme): theme.css, brand.ts, class prefixes, scoping, responsive and motion. Use when restyling storefront components.
---

- Files: `frontend/src/app/theme.css`, `styles.css`, `lib/brand.ts` (copy + images), `public/theme/`.
- Storefront scoped under `.store`; admin under `.admin`. No unscoped global rules. Warm cream theme; prefixes `sf-`, `pcard`, `pdp`/`pdx-`, `hero`. Generic names (`card`, `hero`) collide: use specific ones. Don't reuse short names (`.lbl`).
- Global button/field rules use `:where(...)`; don't add `:not()` chains. Style controls once at end of `styles.css`; no per-component select/button restyling. Motion block at end of `styles.css`, off under `prefers-reduced-motion`; see skills `transitions-dev` / `transitions-polish`.
- Icons from `components/Icons.tsx` (SVG), not glyphs like `+`/`→`.
- Don't use `useSearchParams` without Suspense; read `location.search` in an effect.
- Verify at 390px for horizontal overflow; load pages twice after admin changes (cache, stale-while-revalidate).
