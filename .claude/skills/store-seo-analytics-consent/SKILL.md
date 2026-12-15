---
name: store-seo-analytics-consent
description: UtsavVibe storefront SEO (canonical, hreflang, JSON-LD, sitemap, robots), security headers/CSP, first-party tracking, cookie consent, GA4 and Meta Pixel, redirects. Use when changing lib/seo.ts, JsonLd, sitemap/robots, next.config headers, Tracker, ConsentBanner or proxy.ts.
---

- SEO: `lib/seo.ts` (`siteOrigin()`: Online Store `publicUrl`, else `NEXT_PUBLIC_SITE_URL`, else `STOREFRONT_URL`; `marketAlternates()` gives canonical + hreflang en-GB/en-US/en-CA + x-default; `priceStr()`), `components/store/JsonLd.tsx` (escapes `<`), `app/sitemap.ts`, `app/robots.ts` (built from public API). JSON-LD: product (Offer per variant), collection, home (Organization + WebSite), blog post, breadcrumbs. Blog/CMS/policies canonical = first market. Cart, order, `/p/*`, 404 are noindex; admin and api send `X-Robots-Tag: noindex`. One `<h1>` per page; images need alt, size, lazy except main gallery image.
- Headers in `next.config.mjs`: CSP (extend `script-src`/`img-src`/frame hosts when adding third parties), HSTS prod only, nosniff, frame DENY. Forms may post only to self or `checkout.stripe.com`.
- Consent: `ConsentBanner`, `lib/consent.ts`, localStorage `uv_consent`. `Tracker` + `lib/track.ts` send first-party events to `POST /api/store/track` (no IP stored, query stripped). GA4 (`NEXT_PUBLIC_GA_ID`) and Meta Pixel (`NEXT_PUBLIC_META_PIXEL_ID`) load only after "Accept all"; CSP hosts allowed only when ids set. Meta CAPI purchase only with `Order.metaConsent`.
- Redirects/301s: `frontend/src/proxy.ts` (admin redirects + Shopify patterns); it also copies the staff cookie into `Authorization: Bearer`.
- Market memory cookie `uv_market`; `/` opens last market.
