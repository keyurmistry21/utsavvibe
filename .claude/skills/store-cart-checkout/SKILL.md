---
name: store-cart-checkout
description: UtsavVibe storefront cart and checkout: cart context, quote, discount and gift card codes, province tax, Stripe Payment Element (card/Apple/Google Pay), hosted Stripe Checkout, order confirmation. Use when changing CartPage, EmbeddedPay, cart.tsx, /api/store/quote|checkout or webhook.
---

Also read skill `backend` "Checkout / Stripe changes".

- UI `components/store/{CartPage,EmbeddedPay,cart,CartLink,ClearCart}.tsx`; pages `[market]/cart`, `[market]/order/[number]`. Cart is per-market localStorage; client sends only `variantId` + `quantity` (+codes, address, region).
- API `routes/store.ts`: `POST /quote` (never throws on stock; returns `stock[]`, `discount`, `giftCardApplied`, `amountDue`, tax label/breakdown), `POST /checkout`, `GET /payment-config`, `GET /recover/:token`. `priceCart` is the single pricing path.
- Checkout: price from DB per market, check active+market+stock (lock variant rows, minus `reservedUnits`), create pending Order, then Stripe Session (market currency; tax separate line when exclusive; shipping as `shipping_options`). On Stripe failure cancel order and release gift card/discount.
- `amountDue` 0: button "Place order", no Stripe. Embedded pay needs `STRIPE_PUBLISHABLE_KEY` and webhook event `payment_intent.succeeded`; Apple Pay needs domain registered + HTTPS. Without publishable key only hosted page shows. Card numbers never touch our server.
- Webhook (raw body, registered before `express.json()`) idempotent via `settlePaidOrder`; first paid flip decrements stock, sends confirmation, issues gift cards, runs fraud checks.
- Rate limits: checkout 10/10min, quote 90/min; max 5 open checkouts per email/hour.
- Forms use `useValidation`; province select when market has regions; ticking the cart-reminder box is the consent for abandoned emails.
- Test with `stripe listen --forward-to localhost:4000/api/webhooks/stripe` and card 4242 4242 4242 4242 once keys exist.
