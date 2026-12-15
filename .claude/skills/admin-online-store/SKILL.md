---
name: admin-online-store
description: Admin Online Store area in UtsavVibe: Pages, FAQ and testimonial sections, Blog posts, Files, Redirects, Celebration gallery, Preferences (menus, announcement, popup, SEO, filters, product card settings). Use when changing these screens or routes.
---

Perms: read `online_store.view|manage`, write `online_store.manage`. UI under `app/admin/online-store/{pages,blog,files,gallery,redirects,preferences,sections}`.

| Feature | API | UI |
|---|---|---|
| Pages, FAQ | `routes/onlineStore.ts` | `Pages.tsx`, `FaqGroups.tsx`, `FestivalPageEditor.tsx` |
| Preferences (JSON in `Setting` key `onlineStore`, `loadPrefs()`) | same | `Preferences.tsx`, `Menus.tsx`, `ProductFilterSettings.tsx`, `ProductListingCardSettings.tsx`, `HomeEditor.tsx` |
| Blog | `routes/blog.ts` | `BlogPosts.tsx` |
| Files | `routes/files.ts` | `Files.tsx` |
| Redirects | `routes/redirects.ts` | `Redirects.tsx` |
| Celebration gallery | `routes/gallery.ts` | `CelebrationGallery.tsx` |
| Testimonials | `routes/testimonials.ts` | `TestimonialGroups.tsx` |

## Rules
- All rich text goes through `sanitizeDescription` on every save; `RichTextEditor` has `</> HTML` button.
- Handles unique with friendly 400/409 under the field.
- Blog public only when `published` and `publishedAt <= now`; cover must be `/uploads/...` or https; `POST /blog/images` re-encodes to WebP.
- Gallery: new uploads start hidden; EXIF stripped; HEIC accepted (file name checked since MIME is often empty); AVIF rejected. Only upload with customer permission.
- Menu links: `/pages/about` style (relative to market) or full https/mailto.
- Redirects: `Redirect` table + Shopify URL patterns served as 301 by `frontend/src/proxy.ts`.
- Storefront reads of pages/blog/policies/gallery are `no-store` so unpublishing 404s at once.
- Not built: Themes, multiple blogs, Quebec French.
