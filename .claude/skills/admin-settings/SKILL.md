---
name: admin-settings
description: Admin Settings screens in UtsavVibe other than Users/Roles: General (ship-from), Payments (Stripe status), Checkout and tax, Locations, Notifications (email), Policies, Appearance (field styles), Apps and API, Security (2FA, log), My account. Use when changing any /admin/settings/* page.
---

Settings swaps the main sidebar for `settingsLinks` in `nav.ts` (collapsed icon rail, CSS-only transitions).

| Screen | UI | API / perm |
|---|---|---|
| General, Notifications | `Settings.tsx` (`ShipFrom`, `EmailSettings`) | `routes/settings.ts`, `settings.manage` (GET open) |
| Checkout and tax | `CheckoutSettings.tsx` | `/settings/checkout`; Stripe Tax toggle, high-value threshold |
| Payments | `Payments.tsx` | `routes/payments.ts` read-only (`accounts.retrieveCurrent()`); no card/bank numbers ever |
| Locations | `Locations.tsx` | `routes/locations.ts`; first is default, can't delete/deactivate it; `ensureDefaultLocation()` |
| Policies | `Policies.tsx` | `routes/policies.ts`; 7 keys `refund, privacy, terms, shipping, contact, legal, cancellation`; empty = unpublished; sanitized |
| Appearance | `Settings.tsx`, `lib/fieldStyle.ts`, `fields.css` | local; 5 field styles, new inputs must join `fields.css` selector list |
| Apps and API | `Apps.tsx` | `routes/integrations.ts`, `integrations.manage`; API keys `uvk_` (sha256 stored, shown once, never Owner role), webhooks via `webhooks.ts` + `ssrf.ts` |
| Security | `Security.tsx` | `routes/auth.ts` 2FA; TOTP secret AES-GCM; log needs `users.manage`; `audit()` never logs secrets |
| My account | `AccountSettings.tsx` | `routes/auth.ts` profile/password/preferences |

Webhook signature: `x-utsavvibe-signature: t=<unix>,v1=<hmac("<t>.<body>")>`, 3 attempts, logged. Keys live in `backend/.env` only; never commit credentials.
