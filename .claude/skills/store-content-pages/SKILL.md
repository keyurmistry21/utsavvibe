---
name: store-content-pages
description: UtsavVibe storefront content: CMS pages (About, Contact, FAQ, Rakhi, Ganesha), blog, policies, header/footer menus, announcement bar, pop-up, testimonials, footer. Use when changing /[market]/pages|blog|policies, StoreContent, Header, SitePopup, Menus rendering.
---

- Pages `[market]/pages/[handle]`, `[market]/blog[/handle]`, `[market]/policies/[key]`, layout `[market]/layout.tsx` (reads site prefs via `getSite()`, falls back to defaults if API fails).
- Components `components/store/`: `Header`, `StoreContent`, `AboutPage`, `ContactPage`, `ContactForm`, `RakhiPage`, `GaneshaPage`, `FooterAbout`, `FooterContact`, `SitePopup`, `Testimonials`, `StoreAssurances`, `HeroSlider`, `HomeSections`.
- Public API `routes/store.ts`: `/site`, `/pages[/:handle]`, `/blog[/:handle]`, `/policies[/:key]`, `/faq/:id`, `/testimonials/home`, `POST /contact`.
- `getPage`, blog and policies fetch with `no-store`: Next never replaces a cached 200 with a later 404, so unpublishing would stay online.
- Only visible pages, published (and not future-dated) posts, non-empty policies are returned.
- Content is sanitized on save; theme styling of rich tags is under `.sf .desc`.
- `npm run seed:content` adds starter pages, 3 collections, menus and pop-up (fills only what is missing).
- Edited in admin: see skill `admin-online-store`.
