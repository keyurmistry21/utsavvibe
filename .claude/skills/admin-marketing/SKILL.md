---
name: admin-marketing
description: Admin Marketing in UtsavVibe: Google/Meta product feeds, abandoned-checkout reminders, email and SMS campaigns, Meta Conversions API, Instagram feed. Use when changing Marketing.tsx, Campaigns.tsx, abandoned.ts, feeds.ts, campaigns.ts.
---

- Perms: `marketing.view`; writes `integrations.manage`. Routes: `routes/integrations.ts` (`/marketing`, `/abandoned`), `routes/feeds.ts` (public `/api/store/feeds/google/<market>.xml`, `/meta/<market>.csv`), `routes/campaigns.ts`.
- UI `Marketing.tsx` (+ `Marketing.module.css`), `Campaigns.tsx`, `CopyBox.tsx`.
- Feeds: active, non-gift-card products; per-market currency/price/shipping.
- `abandoned.ts`: every 10 min if enabled; only customers who ticked the reminder box; once per order; recover link `/<market>/cart?recover=<token>` (256-bit); HMAC-signed unsubscribe + `List-Unsubscribe`. No consent = no email.
- Campaigns: only `acceptsEmail/acceptsSms`; one send per campaign (status flip), unsubscribe link; SMS via `sms.ts` (Twilio).
- `metaCapi.ts` sends purchase only when shopper accepted cookies (`Order.metaConsent`). `instagram.ts` feed. All off until env keys set; not tested live.
