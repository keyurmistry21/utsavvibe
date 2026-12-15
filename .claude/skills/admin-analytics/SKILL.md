---
name: admin-analytics
description: Admin Home and Analytics in UtsavVibe: earnings by period, yearly revenue, profit, sales insights, traffic, tax by province report. Use when changing Home.tsx, Dashboard.tsx, Insights.tsx, Charts.tsx or routes/analytics.ts.
---

- API `routes/analytics.ts` (`/api/admin/analytics`, `analytics.view`): `summary` (`from`,`to` inclusive UTC days or `days=N`, `market=`), `yearly`, `status`, `insights`, `traffic`, `home`, `home/extra`, `tax`.
- UI `Home.tsx`, `AnalyticsTabs.tsx` -> `Dashboard.tsx` (Earnings) + `Insights.tsx`, `Charts.tsx`, `DateRangePicker.tsx`. Styles `ep-*` classes.
- Revenue = paid-order totals; net = revenue - tax; profit = net - expenses. Rows are per currency; never sum currencies.
- Market-limited staff see only their markets/currencies (`limitWhere`).
- Source attribution: purchase `TrackEvent`s carry `/<market>/order/<number>`.
- Tax report shows GST/HST/PST/QST parts from `Order.taxBreakdown`.
- Charts: follow the `dataviz` skill palette rules.
