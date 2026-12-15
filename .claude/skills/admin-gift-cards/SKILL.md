---
name: admin-gift-cards
description: Admin Gift cards in UtsavVibe: issue, sell as products, redeem at checkout, ledger, adjust, email, disable. Use when changing GiftCards.tsx, giftCards.ts or routes/giftCards.ts.
---

- API `routes/giftCards.ts` (`gift_cards.view|manage`), logic `backend/src/giftCards.ts`. UI `GiftCards.tsx` (`/admin/gift-cards`). Product editor "Gift card" switch.
- Code: 16 chars no 0/O/1/I (`XXXX-XXXX-XXXX-XXXX`), matched ignoring case/space/dash. Works only in markets with the card's currency.
- `balance` changes only through `GiftCardTx` rows: `issue`, `redeem`, `release`, `adjust`.
- Checkout: `giftCardFor` + `splitPayment`; card never covers more than items+tax; Stripe charge never under 0.50. Amount is reserved atomically in the order transaction, passed to Stripe as a coupon, released idempotently (`releaseForOrder`) on Stripe failure, session expiry or staff cancel. Fully covered = order created paid (`paymentMethod: gift_card`), no Stripe session.
- Gift cards cannot buy gift cards. Paid orders issue one card per unit (`issueForPaidOrder` from webhook, idempotent per `OrderItem`) and email the buyer.
- Draft orders reject gift card products.
- Brute-force guard: IP locked after 8 bad code guesses.
