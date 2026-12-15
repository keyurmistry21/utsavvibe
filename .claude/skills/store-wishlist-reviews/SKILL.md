---
name: store-wishlist-reviews
description: UtsavVibe storefront wishlist (this device only) and product reviews (read/submit). Use when changing wishlistContext, WishlistPage or components/store/Reviews.tsx.
---

- Wishlist: `components/store/{wishlistContext.tsx,WishlistPage.tsx}`, page `[market]/wishlist`; localStorage only, no server table.
- Reviews: `components/store/Reviews.tsx`; API `routes/reviews.ts` public `GET/POST /api/store/reviews/:handle`. Verified buyers (signed in, paid order containing the product) auto-approved; others moderated (admin skill `admin-reviews`). Text stripped of tags: render as plain text. Review stars feed Product JSON-LD where present.
