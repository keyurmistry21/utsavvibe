---
name: admin-reviews
description: Admin Reviews moderation in UtsavVibe. Use when changing Reviews.tsx or routes/reviews.ts.
---

- API `routes/reviews.ts`: admin at `/api/admin/reviews` (`reviews.view|manage`, migration marker `permsSplit.v2`); public read/submit at `/api/store/reviews/:handle`.
- UI admin `Reviews.tsx` (`/admin/reviews`); storefront `components/store/Reviews.tsx`.
- Verified buyer = signed in (customer account) with a paid order containing the product: auto-approved. Others wait for moderation.
- Text is stripped of tags on save; render as text, never HTML.
