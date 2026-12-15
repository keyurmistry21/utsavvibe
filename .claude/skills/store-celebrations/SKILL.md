---
name: store-celebrations
description: UtsavVibe Customer Celebration Gallery on the storefront: /[market]/celebrations clothesline wall, viewer, home strip. Use when changing CelebrationWall, CelebrationStrip or GET /api/store/gallery.
---

- Page `[market]/celebrations/page.tsx`; components `CelebrationWall.tsx` (clothesline, 3 prints per string on desktop, load more on scroll, full-screen viewer), `CelebrationStrip.tsx` (home; renders nothing when no photo is published).
- Public API `GET /api/store/gallery` fetched `no-store`. Table `CelebrationPhoto` (image/thumb, caption, name, place, year, optional `productHandle`, `published`, `sortOrder`).
- Admin side: skill `admin-online-store` (`CelebrationGallery.tsx`, `routes/gallery.ts`). Images re-encoded, EXIF stripped, HEIC/HEIF converted by `processImage` (`images.ts`); new uploads start hidden.
- Only use photos with the customer's permission.
