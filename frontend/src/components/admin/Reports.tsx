"use client";

import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { money } from "@/lib/api";
import { today } from "@/lib/dates";
import { useAdminMarket } from "@/lib/adminMarket";
import { useApi } from "./hooks";
import { DateRangePicker } from "./DateRangePicker";
import { Columns, Donut, HBars, HeatStrip, PALETTE } from "./Charts";
import {
  PRE,
  ago,
  secs,
  num,
  dec1,
  flag,
  countryName,
  pct,
  plural,
  WEEK,
  cap,
  reduced,
  I,
  Icon,
  TABS,
  Tab,
  GLOSSARY,
  Kpi,
  Card,
  Table,
  Empty,
  Tip,
  Takeaways,
  Funnel,
  Skeleton,
  Failed,
  Load,
  WorldMap,
} from "./ReportsUi";

/* ---------- tabs ---------- */
type Geo = { visits: number; unknown: number; devices: Record<string, number>; truncated: boolean; countries: { country: string; visits: number; views: number; carts: number; purchases: number; avgSeconds: number; pagesPerVisit: number }[]; cities: { country: string; region: string; city: string; visits: number }[]; points: { lat: number | null; lng: number | null; city: string; country: string; visits: number }[] };
type Beh = { visits: number; avgSessionSeconds: number; pagesPerVisit: number; bounceRate: number; truncated: boolean; hours: number[]; weekdays: number[]; topPages: PageRow[]; slowPages: PageRow[]; entryPages: PageRow[]; exitPages: PageRow[]; flows: { from: string; fromTitle: string; to: string; toTitle: string; count: number }[] };
type PageRow = { path: string; title: string; views: number; visitors: number; avgSeconds: number | null; entries: number; exits: number; exitRate: number };
type ProdRow = { id: string; title: string; handle: string; views: number; viewers: number; carts: number; units: number; likes: number; sold: number; revenue: Record<string, number>; viewToCart: number };
type Prod = { truncated: boolean; mostViewed: ProdRow[]; mostAdded: ProdRow[]; mostLiked: ProdRow[]; mostSold: ProdRow[]; viewedNeverBought: ProdRow[]; all: ProdRow[] };
type Carts = { truncated: boolean; funnel: { visits: number; addedToCart: number; landedOnCart: number; startedPayment: number; purchased: number }; cartUnitsAdded: number; cartsLeft: number; unitsLeft: number; leftBeforeCart: number; leftOnCartPage: number; startedNotPaid: number; cartRecoveryRate: number; leftBehind: { id: string; title: string; units: number }[]; daily: { date: string; carts: number; bought: number }[]; abandonedOrders: { number: number; at: string; total: number; currency: string; market: string; email: string | null; name: string; items: string[]; reminded: boolean }[]; abandonedTotals: { currency: string; orders: number; value: number }[] };
type SRow = { product: string; variant: string; sku: string | null; market: string; quantity: number; sold30: number; views30: number; carts30: number; canOversell: boolean };
type Stock = { tracked: number; soldOutCount: number; lowCount: number; soldOut: SRow[]; low: SRow[]; notSelling: { id: string; product: string; units: number }[] };
type Sales = { totals: { currency: string; orders: number; gross: number; net: number; tax: number; shipping: number; discounts: number; refunds: number; units: number; aov: number; unitsPerOrder: number; newCustomers: number; repeatCustomers: number; refundRate: number }[]; products: { title: string; currency: string; units: number; revenue: number }[]; markets: { market: string; currency: string; orders: number; sales: number }[]; discountCodes: { code: string; currency: string; uses: number; discount: number }[]; paymentMethods: { method: string; currency: string; orders: number; sales: number }[]; topCustomers: { email: string; name: string; currency: string; orders: number; spent: number }[] };
const rev = (r: Record<string, number>) => Object.entries(r).map(([c, v]) => money(v, c)).join(" + ") || "–";
const pageLabel = (p: { path: string; title: string }) => <span title={p.path}>{p.title || p.path}<small className="rp-path">{p.path}</small></span>;
const useRep = <T,>(name: string, qs: string) => useApi<T>(`/reports/${name}?${qs}`);

function GeoTab({ qs }: { qs: string }) {
  const r = useRep<Geo>("geo", qs);
  return (
    <Load r={r}>{(data) => {
      const top = data.countries[0];
      const located = data.visits - data.unknown;
      const mobile = data.devices.mobile ?? 0;
      const tips: Tip[] = [];
      if (!data.visits) tips.push({ tone: "info", text: "No visits in this period yet. Try a longer date range." });
      if (top && located) tips.push({ tone: "good", text: <>Most visitors come from <b>{flag(top.country)} {countryName(top.country)}</b>: {pct(top.visits, located)} of visits we could place.</> });
      if (data.visits && mobile) tips.push({ tone: mobile / data.visits > 0.5 ? "warn" : "info", text: <>{pct(mobile, data.visits)} of visits are on a phone{mobile / data.visits > 0.5 ? ", so check your shop looks great on mobile" : ""}.</> });
      if (data.unknown > data.visits / 2 && data.visits) tips.push({ tone: "info", text: "More than half of visits could not be placed on the map. That is normal for visits from before this report existed or from VPNs and private networks." });
      const devices = Object.entries(data.devices);
      return (
        <>
          <Takeaways tips={tips} />
          <div className="rp-kpis">
            <Kpi label="Visits" value={data.visits} note="one per browser session" icon={I.pin} help="One person opening your shop until they close it. Coming back later counts as a new visit." />
            <Kpi label="Countries" value={data.countries.length} note="we could place" />
            <Kpi label="Cities" value={data.cities.length} note="top 40 listed" />
            <Kpi label="Location unknown" value={data.unknown} note="private networks, VPNs, older visits" tone={data.unknown > data.visits / 2 ? "warn" : undefined} help="We look up each visitor's rough location from their internet address. Some addresses cannot be placed." />
          </div>
          <Card title="Where your website opens" note="Each glow is a city. Bigger means more visits. Hover a glow for the details." wide><WorldMap points={data.points} /></Card>
          <div className="rp-two">
            <Card title="Top countries" note="Visits, how long they stay, and how many bought.">
              <Table head={["Country", "Visits", "Pages / visit", "Avg time", "Added to cart", "Bought"]} empty="No located visits yet. Locations appear for new visits after this was switched on."
                rows={data.countries.map((c) => [<span key="c">{flag(c.country)} {countryName(c.country)}</span>, num(c.visits), c.pagesPerVisit, secs(c.avgSeconds), c.carts, c.purchases])} />
            </Card>
            <Card title="Top cities"><Table head={["City", "Visits"]} empty="No city data yet." rows={data.cities.map((c) => [<span key="c">{flag(c.country)} {c.city || "Unknown city"}{c.region ? `, ${c.region}` : ""}</span>, num(c.visits)])} /></Card>
          </div>
          <Card title="Devices" note="What people use to open your shop.">
            {devices.length ? <Donut slices={devices.map(([k, v], i) => ({ label: cap(k), value: v, color: PALETTE[i % PALETTE.length] }))} center={num(data.visits)} sub="visits" /> : <Empty text="No data yet." />}
          </Card>
          {data.truncated && <p className="muted">Very busy period: only the first 200,000 events are counted.</p>}
        </>
      );
    }}</Load>
  );
}

function BehaviourTab({ qs }: { qs: string }) {
  const r = useRep<Beh>("behaviour", qs);
  return (
    <Load r={r}>{(data) => {
      const tips: Tip[] = [];
      if (data.visits) {
        tips.push({ tone: "info", text: <>A typical visit lasts <b>{secs(data.avgSessionSeconds)}</b> and looks at <b>{dec1(data.pagesPerVisit)} pages</b>.</> });
        tips.push(data.bounceRate > 70 ? { tone: "warn", text: <><b>{data.bounceRate}%</b> of visitors leave after one page. That is high: check that your home page makes it clear what to click next.</> } : { tone: "good", text: <>Only <b>{data.bounceRate}%</b> of visitors leave after one page, so most people keep browsing.</> });
        const f = data.flows[0];
        if (f) tips.push({ tone: "info", text: <>The most common move is from <b>{f.fromTitle}</b> to <b>{f.toTitle}</b> ({plural(f.count, "time")}).</> });
        const ex = data.exitPages[0];
        if (ex) tips.push({ tone: "info", text: <>Most visits end on <b>{ex.title || ex.path}</b>.</> });
      } else tips.push({ tone: "info", text: "No visits in this period yet. Try a longer date range." });
      return (
        <>
          <Takeaways tips={tips} />
          <div className="rp-kpis">
            <Kpi label="Visits" value={data.visits} icon={I.pages} />
            <Kpi label="Time on site" value={data.avgSessionSeconds} fmt={secs} note="active time per visit" help="How long people are really looking at your shop. Hidden tabs and idle time are not counted." />
            <Kpi label="Pages per visit" value={data.pagesPerVisit} fmt={dec1} help="How many different pages a person opens in one visit. Higher means they are exploring." />
            <Kpi label="Bounce rate" value={data.bounceRate} fmt={(n) => `${Math.round(n)}%`} note="left after one page" tone={data.bounceRate > 70 ? "warn" : undefined} help="Visits where the person looked at only one page and left. Lower is better." />
          </div>
          <Card title="What pages people go through" note="The most common step from one page to the next." wide>
            <Table left={2} head={["From this page", "They went to", "People"]} empty="No journeys yet." rows={data.flows.map((f) => [f.fromTitle, <span key="b">→ {f.toTitle}</span>, num(f.count)])} />
          </Card>
          <Card title="Most visited pages" wide>
            <Table head={["Page", "Views", "Visitors", "Avg time on page", "Left from here"]} rows={data.topPages.map((p) => [pageLabel(p), num(p.views), num(p.visitors), secs(p.avgSeconds), `${p.exitRate}%`])} />
          </Card>
          <div className="rp-two">
            <Card title="Where people stay longest" note="Pages with 3 or more views."><Table head={["Page", "Avg time"]} rows={data.slowPages.map((p) => [pageLabel(p), secs(p.avgSeconds)])} /></Card>
            <Card title="Where visits start" note="The first page people see."><Table head={["Page", "Visits"]} rows={data.entryPages.map((p) => [pageLabel(p), num(p.entries)])} /></Card>
            <Card title="Where visits end" note="The last page before people leave." help="'Left from here' is how often a page was the last one in a visit."><Table head={["Page", "Visits ended", "Share"]} rows={data.exitPages.map((p) => [pageLabel(p), num(p.exits), `${p.exitRate}%`])} /></Card>
          </div>
          <div className="rp-two">
            <Card title="Busiest hours" note="Times are UTC (world time)."><HeatStrip values={data.hours} fmt={(n) => `${n} page views`} /></Card>
            <Card title="Busiest days"><Columns items={data.weekdays.map((v, i) => ({ label: WEEK[i], value: v }))} fmt={(n) => `${n} page views`} /></Card>
          </div>
        </>
      );
    }}</Load>
  );
}

function ProductsTab({ qs }: { qs: string }) {
  const r = useRep<Prod>("products", qs);
  return (
    <Load r={r}>{(data) => {
      const bars = (rows: ProdRow[], v: (x: ProdRow) => number, unit: string, color: string) => <HBars color={color} items={rows.map((x) => ({ label: x.title, value: v(x), note: `${num(v(x))} ${unit}` }))} fmt={num} empty="No data yet." />;
      const tips: Tip[] = [];
      const mv = data.mostViewed[0], ms = data.mostSold[0], ml = data.mostLiked[0];
      if (mv) tips.push({ tone: "info", text: <><b>{mv.title}</b> is the most viewed product ({plural(mv.views, "view")}).</> });
      if (ms) tips.push({ tone: "good", text: <><b>{ms.title}</b> is the best seller ({plural(ms.sold, "unit")} sold).</> });
      if (ml) tips.push({ tone: "info", text: <>Shoppers like <b>{ml.title}</b> most ({plural(ml.likes, "wishlist save")}).</> });
      if (data.viewedNeverBought.length) tips.push({ tone: "warn", text: <>{plural(data.viewedNeverBought.length, "product")} get lots of views but no sales, such as <b>{data.viewedNeverBought[0].title}</b>. Check the price, photos and stock.</> });
      if (!tips.length) tips.push({ tone: "info", text: "No product activity in this period yet. Product views, carts and likes are counted from the day this report was switched on." });
      return (
        <>
          <Takeaways tips={tips} />
          <div className="rp-two">
            <Card title="Most viewed" note="How often the product page was opened."><>{bars(data.mostViewed, (x) => x.views, "views", "#f9d4a1")}</></Card>
            <Card title="Most added to cart" note="Units put in a basket."><>{bars(data.mostAdded, (x) => x.units, "units", "#f8964d")}</></Card>
            <Card title="Most liked" note="Saved to a wishlist."><>{bars(data.mostLiked, (x) => x.likes, "likes", "#eb5757")}</></Card>
            <Card title="Most sold" note="Units on paid orders."><>{bars(data.mostSold, (x) => x.sold, "sold", "#27ae60")}</></Card>
          </div>
          <Card title="Viewed a lot, never bought" note="5 or more views and no sales." wide>
            <Table head={["Product", "Views", "Added to cart", "Liked"]} empty="Nothing here. Every popular product is selling." rows={data.viewedNeverBought.map((x) => [x.title, num(x.views), x.units, x.likes])} />
          </Card>
          <Card title="All products side by side" wide help="'View → cart' is the share of people who viewed a product and then added it to their cart.">
            <Table head={["Product", "Views", "Added", "Liked", "Sold", "Revenue", "View → cart"]} rows={data.all.map((x) => [x.title, num(x.views), x.units, x.likes, x.sold, rev(x.revenue), x.viewers ? `${x.viewToCart}%` : "–"])} />
          </Card>
          {data.truncated && <p className="muted">Very busy period: only the first 200,000 events are counted.</p>}
        </>
      );
    }}</Load>
  );
}

function CartsTab({ qs }: { qs: string }) {
  const r = useRep<Carts>("carts", qs);
  return (
    <Load r={r}>{(data) => {
      const f = data.funnel;
      const tips: Tip[] = [];
      if (f.addedToCart) {
        tips.push(data.cartsLeft ? { tone: "warn", text: <><b>{plural(data.cartsLeft, "visit")}</b> added something to the cart and left without paying ({plural(data.unitsLeft, "product")} left behind).</> } : { tone: "good", text: "Everyone who added to cart went on to pay." });
        if (data.leftOnCartPage) tips.push({ tone: "warn", text: <><b>{plural(data.leftOnCartPage, "person", "people")}</b> opened the cart / checkout page but never pressed pay. These are your warmest leads: check shipping cost and payment options.</> });
        if (data.startedNotPaid) tips.push({ tone: "warn", text: <><b>{plural(data.startedNotPaid, "person", "people")}</b> started paying but did not finish. Test your checkout yourself to make sure it works.</> });
        tips.push({ tone: "info", text: <>{data.cartRecoveryRate}% of visits that added to cart ended in a purchase.</> });
      } else tips.push({ tone: "info", text: "No carts in this period yet. Cart activity is counted from the day this report was switched on." });
      return (
        <>
          <Takeaways tips={tips} />
          <div className="rp-kpis">
            <Kpi label="Visits that added to cart" value={f.addedToCart} note={`${plural(data.cartUnitsAdded, "product")} added`} icon={I.cart} />
            <Kpi label="Carts not checked out" value={data.cartsLeft} note={`${plural(data.unitsLeft, "product")} left behind`} tone={data.cartsLeft ? "warn" : undefined} help="Visits that put something in the cart but never paid." />
            <Kpi label="On checkout page, not paying" value={data.leftOnCartPage} note="opened the page, never pressed pay" tone={data.leftOnCartPage ? "warn" : undefined} help="They saw the cart / checkout page, which means they were close to buying, but never started payment." />
            <Kpi label="Started payment, did not finish" value={data.startedNotPaid} tone={data.startedNotPaid ? "bad" : undefined} help="They pressed pay but the payment never completed." />
            <Kpi label="Cart to purchase" value={data.cartRecoveryRate} fmt={(n) => `${dec1(n)}%`} tone="ok" help="Of all visits that added to cart, the share that paid." />
          </div>
          <Card title="Shopping funnel" note="Follow the shopper from arriving to paying. Where the bar shrinks most is where you lose people." wide>
            <Funnel steps={[
              { label: "Visits", n: f.visits, hint: "People who opened your shop" },
              { label: "Added to cart", n: f.addedToCart, hint: "Put at least one product in the basket" },
              { label: "Opened the checkout page", n: f.landedOnCart, hint: "Went to the cart to pay" },
              { label: "Started payment", n: f.startedPayment, hint: "Pressed pay" },
              { label: "Paid", n: f.purchased, hint: "Order completed" },
            ]} />
            <p className="muted rp-foot">Added to cart but never opened the checkout page: {plural(data.leftBeforeCart, "visit")}.</p>
          </Card>
          <div className="rp-two">
            <Card title="Products left in carts" note="Added, but the visit never ended in a purchase."><HBars color="#f8964d" items={data.leftBehind.map((x) => ({ label: x.title, value: x.units, note: plural(x.units, "unit") }))} fmt={num} empty="No abandoned carts." /></Card>
            <Card title="Carts per day" note="Visits that added to cart, and how many of them bought."><Table head={["Day", "Carts", "Bought"]} rows={data.daily.slice(-14).reverse().map((d) => [d.date, d.carts, d.bought])} /></Card>
          </div>
          <Card title="Unpaid checkouts" note="Shoppers who gave their details and reached payment but did not pay. Send reminders from Marketing." wide help="These come from real orders waiting for payment, so you can see who they are.">
            {data.abandonedTotals.length > 0 && <p className="rp-foot"><b>{data.abandonedTotals.map((t) => `${plural(t.orders, "unpaid checkout")}, worth ${money(t.value, t.currency)}`).join("  ·  ")}</b></p>}
            <Table head={["Order", "Started", "Customer", "Items", "Value", "Reminder"]} empty="No unpaid checkouts in this period."
              rows={data.abandonedOrders.map((o) => [`#${o.number} · ${o.market}`, new Date(o.at).toLocaleString(), o.email ? `${o.name ? o.name + " · " : ""}${o.email}` : "no email", o.items.join(", "), money(o.total, o.currency), o.reminded ? "Sent" : "–"])} />
          </Card>
        </>
      );
    }}</Load>
  );
}

function StockTab({ market, fresh }: { market: string | null; fresh: string }) {
  const r = useApi<Stock>(`/reports/stock?${market ? `market=${market}&` : ""}${fresh}`);
  return (
    <Load r={r}>{(data) => {
      const name = (x: SRow) => <span>{x.product}{x.variant && <small className="rp-path">{x.variant}{x.sku ? ` · ${x.sku}` : ""}</small>}</span>;
      const tips: Tip[] = [];
      tips.push(data.soldOutCount ? { tone: "warn", text: <><b>{plural(data.soldOutCount, "product option")}</b> are sold out right now. The list below puts the ones people want most at the top.</> } : { tone: "good", text: "Nothing is sold out right now." });
      if (data.lowCount) tips.push({ tone: "warn", text: <>{plural(data.lowCount, "product option")} have 5 or fewer left: order more soon.</> });
      if (data.notSelling.length) tips.push({ tone: "info", text: <>{plural(data.notSelling.length, "product")} have stock but have not sold in 90 days. Consider a discount or a new photo.</> });
      return (
        <>
          <Takeaways tips={tips} />
          <div className="rp-kpis">
            <Kpi label="Sold out now" value={data.soldOutCount} note="options with 0 in stock" tone={data.soldOutCount ? "bad" : "ok"} icon={I.stock} />
            <Kpi label="Running low" value={data.lowCount} note="5 or fewer left" tone={data.lowCount ? "warn" : "ok"} />
            <Kpi label="Stock lines tracked" value={data.tracked} help="One line is one product option (size, colour) in one market." />
          </div>
          <Card title="Sold out right now" note="Sorted by demand in the last 30 days, so restock the top rows first." wide>
            <Table head={["Product", "Market", "Views (30 days)", "Added to cart (30 days)", "Sold (30 days)", "Can oversell?"]} empty="Nothing is sold out."
              rows={data.soldOut.map((x) => [name(x), x.market, x.views30, x.carts30, x.sold30, x.canOversell ? "Yes" : "No"])} />
          </Card>
          <div className="rp-two">
            <Card title="Running low"><Table head={["Product", "Market", "Left", "Sold (30 days)"]} empty="No low stock." rows={data.low.map((x) => [name(x), x.market, x.quantity, x.sold30])} /></Card>
            <Card title="In stock but not selling" note="Stock on hand and no sale in 90 days."><Table head={["Product", "Units on hand"]} empty="Everything in stock has sold recently." rows={data.notSelling.map((x) => [x.product, x.units])} /></Card>
          </div>
        </>
      );
    }}</Load>
  );
}

function SalesTab({ qs }: { qs: string }) {
  const r = useRep<Sales>("sales", qs);
  return (
    <Load r={r}>{(data) => (
      <>
        {!data.totals.length && <Empty text="No paid orders in this period yet. Try a longer date range." />}
        {data.totals.map((t) => {
          const f = (n: number) => money(n, t.currency);
          const mine = <X extends { currency: string }>(rows: X[]) => rows.filter((x) => x.currency === t.currency);
          const best = mine(data.products)[0];
          const tips: Tip[] = [{ tone: "good", text: <>You made <b>{f(t.net)}</b> from {plural(t.orders, "order")} ({f(t.aov)} per order).</> }];
          if (best) tips.push({ tone: "info", text: <>Best seller by revenue: <b>{best.title}</b> ({f(best.revenue)}).</> });
          tips.push({ tone: t.repeatCustomers > t.newCustomers ? "good" : "info", text: <>{plural(t.newCustomers, "new customer")} and {plural(t.repeatCustomers, "returning customer")}.</> });
          if (t.refundRate > 5) tips.push({ tone: "warn", text: <>Refunds are {t.refundRate}% of sales, which is high.</> });
          return (
            <section key={t.currency} className="rp-cur">
              <h3 className="rp-curh">{t.currency}</h3>
              <Takeaways tips={tips} />
              <div className="rp-kpis">
                <Kpi label="Net sales" value={t.net} fmt={f} note="after tax" tone="ok" icon={I.money} help="Money from paid orders after tax. Tax is not your income, so it is left out." />
                <Kpi label="Orders" value={t.orders} note={`${dec1(t.unitsPerOrder)} items per order`} />
                <Kpi label="Average order" value={t.aov} fmt={f} />
                <Kpi label="Discounts given" value={t.discounts} fmt={f} />
                <Kpi label="Refunds" value={t.refunds} fmt={f} note={`${t.refundRate}% of sales`} tone={t.refundRate > 5 ? "warn" : undefined} />
                <Kpi label="Shipping collected" value={t.shipping} fmt={f} />
                <Kpi label="Tax collected" value={t.tax} fmt={f} />
                <Kpi label="New customers" value={t.newCustomers} note={`${num(t.repeatCustomers)} returning`} />
              </div>
              <div className="rp-two">
                <Card title="Best sellers by revenue"><Table head={["Product", "Units", "Revenue"]} rows={mine(data.products).map((p) => [p.title, num(p.units), f(p.revenue)])} /></Card>
                <Card title="Top customers"><Table head={["Customer", "Orders", "Spent"]} empty="No customer emails on these orders." rows={mine(data.topCustomers).map((c) => [c.name ? `${c.name} · ${c.email}` : c.email, c.orders, f(c.spent)])} /></Card>
                <Card title="Discount codes used"><Table head={["Code", "Uses", "Discount given"]} empty="No codes used." rows={mine(data.discountCodes).map((d) => [d.code, d.uses, f(d.discount)])} /></Card>
                <Card title="How customers paid"><Table head={["Method", "Orders", "Sales"]} rows={mine(data.paymentMethods).map((p) => [p.method.replace(/_/g, " "), p.orders, f(p.sales)])} /></Card>
                <Card title="By market"><Table head={["Market", "Orders", "Net sales"]} rows={mine(data.markets).map((m) => [m.market, m.orders, f(m.sales)])} /></Card>
              </div>
            </section>
          );
        })}
      </>
    )}</Load>
  );
}

function OverviewTab({ qs, market, fresh, go }: { qs: string; market: string | null; fresh: string; go: (t: Tab) => void }) {
  const geo = useRep<Geo>("geo", qs), beh = useRep<Beh>("behaviour", qs), prod = useRep<Prod>("products", qs), carts = useRep<Carts>("carts", qs);
  const stock = useApi<Stock>(`/reports/stock?${market ? `market=${market}&` : ""}${fresh}`);
  const err = geo.error || beh.error || prod.error || carts.error || stock.error;
  if (err) return <Failed error={err} retry={() => { geo.reload(); beh.reload(); prod.reload(); carts.reload(); stock.reload(); }} />;
  if (!geo.data || !beh.data || !prod.data || !carts.data || !stock.data) return <Skeleton />;
  const g = geo.data, b = beh.data, p = prod.data, c = carts.data, s = stock.data;
  const tips: Tip[] = [];
  if (!g.visits) tips.push({ tone: "info", text: "No visits in this period yet. Try a longer date range." });
  else {
    tips.push({ tone: "info", text: <><b>{plural(g.visits, "visit")}</b>, each lasting about {secs(b.avgSessionSeconds)} and looking at {dec1(b.pagesPerVisit)} pages.</> });
    const top = g.countries[0];
    if (top) tips.push({ tone: "info", text: <>Most visitors come from <b>{flag(top.country)} {countryName(top.country)}</b>.</> });
    if (c.funnel.addedToCart) tips.push(c.funnel.purchased ? { tone: "good", text: <>{plural(c.funnel.addedToCart, "visit")} added to cart and <b>{c.funnel.purchased}</b> went on to pay.</> } : { tone: "warn", text: <>{plural(c.funnel.addedToCart, "visit")} added to cart but <b>nobody paid</b> yet. See the Checkout tab.</> });
    if (c.cartsLeft) tips.push({ tone: "warn", text: <><b>{plural(c.cartsLeft, "cart")}</b> were left without paying, with {plural(c.unitsLeft, "product")} inside.</> });
    if (p.mostSold[0]) tips.push({ tone: "good", text: <>Best seller: <b>{p.mostSold[0].title}</b> ({plural(p.mostSold[0].sold, "unit")}).</> });
  }
  if (s.soldOutCount) tips.push({ tone: "warn", text: <><b>{plural(s.soldOutCount, "product option")}</b> are sold out right now. See the Stock tab.</> });
  const f = c.funnel;
  const go7: [Tab, string, string][] = [["geo", "Where are my visitors?", "Map, countries and devices"], ["behaviour", "What do they look at?", "Pages, time and journeys"], ["products", "What do people want?", "Viewed, liked, carted, sold"], ["carts", "Why don't they pay?", "Carts and checkout drop-off"], ["stock", "What is sold out?", "Stock and slow movers"], ["sales", "How much did I earn?", "Sales, discounts, customers"]];
  return (
    <>
      <Takeaways tips={tips} title="The short version" />
      <div className="rp-kpis">
        <Kpi label="Visits" value={g.visits} icon={I.pin} help="One person opening your shop until they close it." />
        <Kpi label="Time on site" value={b.avgSessionSeconds} fmt={secs} />
        <Kpi label="Added to cart" value={f.addedToCart} icon={I.cart} />
        <Kpi label="Paid" value={f.purchased} tone="ok" />
        <Kpi label="Sold out now" value={s.soldOutCount} tone={s.soldOutCount ? "bad" : "ok"} icon={I.stock} />
      </div>
      <div className="rp-two">
        <Card title="From visit to payment" note="Where shoppers drop off." help="Each bar is the number of visits that reached that step.">
          <Funnel steps={[{ label: "Visits", n: f.visits, hint: "Opened your shop" }, { label: "Added to cart", n: f.addedToCart, hint: "Put a product in the basket" }, { label: "Opened checkout", n: f.landedOnCart, hint: "Went to the cart to pay" }, { label: "Started payment", n: f.startedPayment, hint: "Pressed pay" }, { label: "Paid", n: f.purchased, hint: "Order completed" }]} />
        </Card>
        <Card title="Most viewed products"><HBars color="#f9d4a1" items={p.mostViewed.slice(0, 6).map((x) => ({ label: x.title, value: x.views, note: `${num(x.views)} views` }))} fmt={num} empty="No product views yet." /></Card>
      </div>
      <Card title="Where do you want to look next?" note="Pick a question. Each one opens a report that answers it." wide>
        <div className="rp-go">{go7.map(([id, q, n], i) => <button key={id} type="button" style={{ ["--i" as string]: i }} onClick={() => go(id)}><b>{q}</b><span>{n}</span><Icon d={I.arrow} size={16} /></button>)}</div>
      </Card>
    </>
  );
}

/* ---------- page ---------- */
export function Reports() {
  const { market } = useAdminMarket();
  const [tab, setTabState] = useState<Tab>("overview");
  const [preset, setPreset] = useState<string>("30d");
  const [custom, setCustom] = useState({ from: ago(29), to: today() });
  const [n, setN] = useState(0);
  const [at, setAt] = useState<Date | null>(null);
  const [welcome, setWelcome] = useState(false);
  const [gloss, setGloss] = useState(false);
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("tab");
    if (t && TABS.some((x) => x[0] === t)) setTabState(t as Tab);
    try { setWelcome(!localStorage.getItem("rp-welcome-v1")); } catch { /* private mode */ }
  }, []);
  const setTab = (t: Tab) => { setTabState(t); history.replaceState(null, "", `/admin/reports${t === "overview" ? "" : `?tab=${t}`}`); window.scrollTo({ top: 0, behavior: reduced() ? "auto" : "smooth" }); };
  const range = useMemo(() => {
    if (preset === "custom") return custom.from && custom.to && custom.from <= custom.to ? custom : null;
    return { from: ago(PRE.find((p) => p.key === preset)!.days), to: today() };
  }, [preset, custom]);
  const fresh = n ? `fresh=${n}` : "";
  const qs = `from=${range?.from ?? ago(29)}&to=${range?.to ?? today()}${market ? `&market=${market}` : ""}${fresh ? `&${fresh}` : ""}`;
  useEffect(() => { setAt(new Date()); }, [n, qs]);
  const dismiss = () => { setWelcome(false); try { localStorage.setItem("rp-welcome-v1", "1"); } catch { /* ignore */ } };
  const onKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex((x) => x[0] === tab);
    const next = e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i + TABS.length - 1) % TABS.length : -1;
    if (next >= 0) { e.preventDefault(); setTab(TABS[next][0]); document.getElementById(`rp-tab-${TABS[next][0]}`)?.focus(); }
  };
  const cur = TABS.find((x) => x[0] === tab)!;
  return (
    <div className="rp-page">
      <i className="hx-orb a" aria-hidden="true" /><i className="hx-orb b" aria-hidden="true" /><i className="hx-orb c" aria-hidden="true" />
      <div className="rp-hero">
        <div className="rp-hero-top">
          <div><h2>Reports</h2><p>See who visits your shop, what they do, and what sells. Pick a question below. Every number has a <b>?</b> that explains it in plain words.</p></div>
          <div className="rp-hero-r">
            <div className="ep-seg" role="group" aria-label="Date range">
              {PRE.map((p) => <button key={p.key} className={preset === p.key ? "on" : ""} onClick={() => setPreset(p.key)}>{p.label}</button>)}
              <button className={preset === "custom" ? "on" : ""} onClick={() => setPreset("custom")}>Custom</button>
            </div>
            {preset === "custom" && <DateRangePicker from={custom.from} to={custom.to} onChange={(from, to) => setCustom({ from, to })} />}
            <button type="button" className="rp-refresh" onClick={() => setN((x) => x + 1)} title="Load the latest numbers"><Icon d={I.refresh} size={15} />Refresh{at && <small>updated {at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small>}</button>
          </div>
        </div>
        <nav className="rp-tabs" role="tablist" aria-label="Report type" onKeyDown={onKey}>
          {TABS.map(([id, label, note, icon]) => (
            <button key={id} title={note} id={`rp-tab-${id}`} role="tab" aria-selected={tab === id} aria-controls="rp-panel" tabIndex={tab === id ? 0 : -1} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
              <Icon d={icon} size={18} /><span><b>{label}</b></span>
            </button>
          ))}
        </nav>
      </div>
      {welcome && (
        <div className="rp-welcome" role="note">
          <span aria-hidden="true">👋</span>
          <div><b>New to reports?</b> Start with <button type="button" className="link" onClick={() => { setTab("overview"); dismiss(); }}>Overview</button>. It shows the most important numbers in plain words. Switch pages with the tabs above, and change the dates at the top right. A &quot;visit&quot; means one person opening your shop in a browser.</div>
          <button type="button" onClick={dismiss}>Got it</button>
        </div>
      )}
      {preset === "custom" && !range && <div className="error">The start date must be on or before the end date.</div>}
      <div className="rp-intro"><h3>{cur[1]}</h3><p>{cur[4]}{range && tab !== "stock" ? ` Showing ${range.from} to ${range.to}${market ? `, market ${market}` : ", all markets"}.` : ""}</p></div>
      <div id="rp-panel" role="tabpanel" aria-labelledby={`rp-tab-${tab}`} key={`${tab}-${n}`} className="rp-enter">
        {tab === "overview" && <OverviewTab qs={qs} market={market || null} fresh={fresh} go={setTab} />}
        {tab === "geo" && <GeoTab qs={qs} />}
        {tab === "behaviour" && <BehaviourTab qs={qs} />}
        {tab === "products" && <ProductsTab qs={qs} />}
        {tab === "carts" && <CartsTab qs={qs} />}
        {tab === "stock" && <StockTab market={market || null} fresh={fresh} />}
        {tab === "sales" && <SalesTab qs={qs} />}
      </div>
      <section className="rp-gloss">
        <button type="button" aria-expanded={gloss} onClick={() => setGloss((g) => !g)}><Icon d={I.help} size={16} />What do these words mean?<span aria-hidden="true">{gloss ? "−" : "+"}</span></button>
        {gloss && <dl>{GLOSSARY.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      </section>
    </div>
  );
}
