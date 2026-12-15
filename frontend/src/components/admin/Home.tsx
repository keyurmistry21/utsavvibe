"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { auth, money, type AdminUser } from "@/lib/api";
import { useCan } from "@/lib/perms";
import { today, ymd } from "@/lib/dates";
import { useApi } from "./hooks";
import { useAdminMarket } from "@/lib/adminMarket";
import { useAdminLocation } from "@/lib/adminLocation";

type Cur = { currency: string; today: number; yesterday: number; week: number; prevWeek: number; ordersToday: number; ordersWeek: number; series: number[] };
type Overview = {
  currencies: Cur[];
  todo: { toFulfil: number; unpaid: number; highRisk: number; lowStock: number; outOfStock: number };
  recent: { id: string; number: number; total: number; currency: string; status: string; paymentStatus: string; channel: string; createdAt: string; risk: string | null; market: string; customer: string }[];
  topProducts: { title: string; quantity: number }[];
  visitors: { sessions: number; purchases: number; conversion: number; today: number };
};
type Extra = {
  money: { currency: string; sales30: number; sales30Prev: number; orders30: number; orders30Prev: number; daily: number[]; weekday: number[]; hour: number[] }[];
  mix: { channel: { label: string; n: number }[]; status: { label: string; n: number }[]; market: { label: string; n: number }[] };
  customers: { newThisMonth: number; total: number; buyers: number; returning: number; top: { name: string; orders: number }[] };
  health: { healthy: number; low: number; out: number };
  giftCards: { count: number; balances: { currency: string; balance: number }[] };
  abandoned: number;
};
type CartsR = { funnel: { visits: number; addedToCart: number; landedOnCart: number; startedPayment: number; purchased: number }; cartsLeft: number; cartRecoveryRate: number };
type GeoR = { visits: number; countries: { country: string; visits: number }[] };
const flag = (cc: string) => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 127397 + c.charCodeAt(0))) : "🌐");
let dn: Intl.DisplayNames | null = null;
const cname = (cc: string) => { try { dn ??= new Intl.DisplayNames(["en"], { type: "region" }); return dn.of(cc) ?? cc; } catch { return cc; } };
const STATUS_COLOR: Record<string, string> = { Fulfilled: "#3ddc97", "To fulfil": "#ffc247", Unpaid: "#9aa7d6", Cancelled: "#ff6b6b", Refunded: "#c78bff" };
const PAL = ["#f8964d", "#f9d4a1", "#3ddc97", "#e9d2bb", "#ff6b6b", "#c9a27a"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const cnt = (n: number) => String(Math.round(n));

function Bars({ items, empty = "Nothing yet." }: { items: { label: ReactNode; value: number; note?: string; color?: string }[]; empty?: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="hx-bars">
      {items.map((p, i) => (
        <li key={i} style={{ ["--i" as string]: i } as CSSProperties}>
          <div><span>{p.label}</span><b>{p.note ?? p.value}</b></div>
          <i><u style={{ width: `${(p.value / max) * 100}%`, ...(p.color ? { background: p.color, boxShadow: `0 0 12px ${p.color}` } : {}) }} /></i>
        </li>
      ))}
      {!items.length && <li className="none">{empty}</li>}
    </ul>
  );
}
type Status = { products: number; stripeConfigured: boolean; webhookConfigured: boolean };

const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};
const payTone = (o: { status: string; paymentStatus: string }): [string, string] =>
  o.status === "cancelled" ? ["Cancelled", "neutral"] : o.paymentStatus === "paid" ? (o.status === "fulfilled" ? ["Fulfilled", "good"] : ["To fulfil", "warn"]) : o.paymentStatus === "refunded" ? ["Refunded", "neutral"] : o.paymentStatus === "failed" ? ["Failed", "bad"] : ["Unpaid", "warn"];
const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const dayLabel = (len: number, i: number) => { const d = new Date(); d.setDate(d.getDate() - (len - 1 - i)); return d.toLocaleDateString("en", { day: "numeric", month: "short" }); };

/** Fades and lifts its children in when they scroll into view (once). */
function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced() || typeof IntersectionObserver === "undefined") { setOn(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setOn(true); io.disconnect(); } }, { threshold: 0.12 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className={`hx-rev ${on ? "in" : ""} ${className}`} style={{ ["--d" as string]: `${delay}ms` } as CSSProperties}>{children}</div>;
}

/** Counts up to the target once the element is on screen. */
function Count({ value, fmt }: { value: number; fmt: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [v, setV] = useState(0);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced() || typeof IntersectionObserver === "undefined") { setSeen(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!seen) return;
    if (reduced()) { setV(value); return; }
    let raf = 0, t0 = 0;
    const step = (t: number) => { if (!t0) t0 = t; const p = Math.min(1, (t - t0) / 1100); setV(value * (1 - Math.pow(1 - p, 3))); if (p < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [seen, value]);
  return <span ref={ref}>{fmt(seen ? v : 0)}</span>;
}

function Delta({ now, before }: { now: number; before: number }) {
  if (!before && !now) return <em className="hx-d flat">no change</em>;
  if (!before) return <em className="hx-d up">▲ new</em>;
  const p = Math.round(((now - before) / before) * 100);
  return <em className={`hx-d ${p > 0 ? "up" : p < 0 ? "down" : "flat"}`}>{p > 0 ? "▲" : p < 0 ? "▼" : "•"} {Math.abs(p)}%</em>;
}

/** Smooth glowing area chart with a hover read-out. The line draws itself when it scrolls into view. */
function GlowArea({ points, fmt, color = "#f8964d", id }: { points: { label: string; value: number }[]; fmt: (n: number) => string; color?: string; id: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640, H = 200, P = 14;
  const max = Math.max(1, ...points.map((p) => p.value));
  const x = (i: number) => P + (points.length > 1 ? (i / (points.length - 1)) * (W - P * 2) : (W - P * 2) / 2);
  const y = (v: number) => H - P - (v / max) * (H - P * 2 - 10);
  let d = "";
  points.forEach((p, i) => {
    if (!i) { d = `M${x(0)} ${y(p.value)}`; return; }
    const mx = (x(i - 1) + x(i)) / 2;
    d += ` C${mx} ${y(points[i - 1].value)} ${mx} ${y(p.value)} ${x(i)} ${y(p.value)}`;
  });
  const area = points.length ? `${d} L${x(points.length - 1)} ${H} L${x(0)} ${H} Z` : "";
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(points.length - 1, Math.round(((px - P) / (W - P * 2)) * (points.length - 1)))));
  };
  const hp = hover != null ? points[hover] : null;
  return (
    <div className="hx-chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Sales chart" onPointerMove={move} onPointerLeave={() => setHover(null)}>
        <defs>
          <linearGradient id={`a-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".5" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient>
          <filter id={`g-${id}`} x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="4" /></filter>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} className="grid" x1={P} x2={W - P} y1={H - P - f * (H - P * 2 - 10)} y2={H - P - f * (H - P * 2 - 10)} />)}
        {area && <path className="fill" d={area} fill={`url(#a-${id})`} />}
        {d && <path className="glow" d={d} stroke={color} filter={`url(#g-${id})`} pathLength={1} />}
        {d && <path className="line" d={d} stroke={color} pathLength={1} />}
        {hp && hover != null && <g><line className="cur" x1={x(hover)} x2={x(hover)} y1="0" y2={H} /><circle cx={x(hover)} cy={y(hp.value)} r="5" fill="#fff" stroke={color} strokeWidth="3" /></g>}
      </svg>
      {hp && hover != null && <div className="hx-tip" style={{ left: `${(x(hover) / W) * 100}%` }}><b>{fmt(hp.value)}</b><span>{hp.label}</span></div>}
      <div className="hx-axis"><span>{points[0]?.label}</span><span>{points[points.length - 1]?.label}</span></div>
    </div>
  );
}

/** Ring made of colored segments that sweep in. */
function Ring({ parts, center, sub }: { parts: { v: number; color: string; label: string }[]; center: string; sub: string }) {
  const total = parts.reduce((a, p) => a + p.v, 0);
  let off = 0;
  return (
    <div className="hx-ring">
      <svg viewBox="0 0 120 120" role="img" aria-label={parts.map((p) => `${p.label} ${p.v}`).join(", ")}>
        <circle className="bg" cx="60" cy="60" r="48" pathLength={100} />
        {total > 0 && parts.filter((p) => p.v > 0).map((p) => {
          const len = (p.v / total) * 100;
          const el = <circle key={p.label} className="seg" cx="60" cy="60" r="48" pathLength={100} stroke={p.color} style={{ ["--len" as string]: Math.max(0, len - 1.2), strokeDashoffset: -off } as CSSProperties} />;
          off += len;
          return el;
        })}
      </svg>
      <div><b>{center}</b><span>{sub}</span></div>
    </div>
  );
}

export function Home() {
  const router = useRouter();
  const { market } = useAdminMarket();
  const { location: wloc } = useAdminLocation();
  const lq = wloc ? `&location=${wloc}` : "";
  const { can } = useCan();
  const { data, error } = useApi<Overview>(`/analytics/home?x=1${market ? `&market=${market}` : ""}${lq}`);
  const { data: status } = useApi<Status>("/analytics/status");
  const { data: ex } = useApi<Extra>(`/analytics/home/extra?x=1${market ? `&market=${market}` : ""}${lq}`);
  const from = (() => { const d = new Date(); d.setDate(d.getDate() - 29); return ymd(d); })();
  const rq = `from=${from}&to=${today()}${market ? `&market=${market}` : ""}`;
  const { data: carts } = useApi<CartsR>(`/reports/carts?${rq}`);
  const { data: geo } = useApi<GeoR>(`/reports/geo?${rq}`);
  const [user, setUser] = useState<AdminUser | null>(null);
  useEffect(() => { auth<AdminUser>("/me").then(setUser).catch(() => {}); }, []);

  const t = data?.todo;
  const attention = t ? [
    { n: t.toFulfil, label: "to fulfil", href: "/admin/orders?status=open", tone: "warn" },
    { n: t.unpaid, label: "unpaid checkouts", href: "/admin/orders", tone: "info" },
    { n: t.highRisk, label: "high-risk orders", href: "/admin/orders", tone: "bad" },
    { n: t.outOfStock, label: "sold out", href: "/admin/inventory", tone: "bad" },
    { n: t.lowStock, label: "running low", href: "/admin/inventory", tone: "warn" },
  ].filter((x) => x.n > 0) : [];

  const setup = status && (status.products === 0 || !status.stripeConfigured || !status.webhookConfigured) ? [
    { done: status.products > 0, title: "Add your first product", href: "/admin/products/new", cta: "Add product" },
    { done: status.stripeConfigured, title: "Connect Stripe (STRIPE_SECRET_KEY in backend/.env)", href: "https://docs.stripe.com/keys", cta: "How" },
    { done: status.webhookConfigured, title: "Add the Stripe webhook (STRIPE_WEBHOOK_SECRET)", href: "https://docs.stripe.com/webhooks", cta: "How" },
  ] : null;

  const health = ex?.health;
  const healthTotal = health ? health.healthy + health.low + health.out : 0;
  const topMax = Math.max(1, ...(data?.topProducts.map((p) => p.quantity) ?? [1]));

  return (
    <div className="hx">
      <i className="hx-orb a" aria-hidden="true" /><i className="hx-orb b" aria-hidden="true" /><i className="hx-orb c" aria-hidden="true" />
      <div className="hx-in">
        <header className="hx-head">
          <div>
            <small>{new Date().toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" })} · {market ? `${market} market` : "all markets"}</small>
            <h1>{greeting()}{user?.name ? `, ${user.name.split(" ")[0]}` : ""}</h1>
          </div>
          <div className="hx-actions">
            {can("orders.create") && <Link href="/admin/sell">Sell in store</Link>}
            {can("orders.create") && <Link href="/admin/orders/new">Create order</Link>}
            {can("products.manage") && <Link href="/admin/products/new" className="pri">Add product</Link>}
            {can("analytics.view") && <Link href="/admin/reports">Reports →</Link>}
          </div>
        </header>

        {setup && (
          <Reveal><div className="hx-g hx-setup">
            <b>Get your store ready · {setup.filter((s) => s.done).length} of {setup.length} done</b>
            <ul>{setup.map((s) => <li key={s.title} className={s.done ? "done" : ""}><i aria-hidden="true">{s.done ? "✓" : ""}</i><span>{s.title}</span>{!s.done && (s.href.startsWith("http") ? <a href={s.href} target="_blank" rel="noreferrer">{s.cta}</a> : <Link href={s.href}>{s.cta}</Link>)}</li>)}</ul>
          </div></Reveal>
        )}

        {error && <div className="hx-g hx-note">Live numbers are available to staff with analytics access.</div>}
        {!data && !error && <div className="hx-skel" aria-busy="true"><i /><i /><i /></div>}

        {data && (
          <>
            <div className="hx-attn" aria-label="Needs attention">
              {attention.length === 0 && !ex?.abandoned ? <span className="hx-chip good">✓ Nothing needs your attention</span> : attention.map((a, i) => <Link key={a.label} href={a.href} className={`hx-chip ${a.tone}`} style={{ ["--d" as string]: `${i * 70}ms` } as CSSProperties}><b>{a.n}</b> {a.label}</Link>)}
              {!!ex?.abandoned && <Link href="/admin/marketing" className="hx-chip info"><b>{ex.abandoned}</b> abandoned checkouts</Link>}
            </div>

            {data.currencies.map((c, ci) => {
              const m = ex?.money.find((x) => x.currency === c.currency);
              const f = (n: number) => money(n, c.currency);
              const series = m?.daily ?? c.series;
              const aov = m && m.orders30 ? Math.round(m.sales30 / m.orders30) : 0;
              const aovPrev = m && m.orders30Prev ? Math.round(m.sales30Prev / m.orders30Prev) : 0;
              return (
                <Reveal key={c.currency} delay={ci * 80}>
                  <section className="hx-g hx-money">
                    <div className="hx-hero">
                      <span className="hx-lbl">Sales today · {c.currency} <em>net of tax</em></span>
                      <b className="hx-big"><Count value={c.today} fmt={f} /></b>
                      <div className="hx-sub"><Delta now={c.today} before={c.yesterday} /> <span>vs yesterday ({f(c.yesterday)}) · {c.ordersToday} order{c.ordersToday === 1 ? "" : "s"} so far</span></div>
                      <div className="hx-mini">
                        <div><span>Last 7 days</span><b><Count value={c.week} fmt={f} /></b><Delta now={c.week} before={c.prevWeek} /></div>
                        {m ? (
                          <>
                            <div><span>Last 30 days</span><b><Count value={m.sales30} fmt={f} /></b><Delta now={m.sales30} before={m.sales30Prev} /></div>
                            <div><span>Orders, 30 days</span><b><Count value={m.orders30} fmt={(n) => String(Math.round(n))} /></b><Delta now={m.orders30} before={m.orders30Prev} /></div>
                            <div><span>Average order</span><b><Count value={aov} fmt={f} /></b><Delta now={aov} before={aovPrev} /></div>
                          </>
                        ) : (
                          <div><span>Average order</span><b><Count value={c.ordersWeek ? Math.round(c.week / c.ordersWeek) : 0} fmt={f} /></b><em className="hx-d flat">7 days</em></div>
                        )}
                      </div>
                    </div>
                    <div className="hx-plot">
                      <span className="hx-lbl">Sales, last {series.length} days</span>
                      <GlowArea id={c.currency} fmt={f} color={ci % 2 ? "#f9d4a1" : "#f8964d"} points={series.map((v, i) => ({ label: dayLabel(series.length, i), value: v }))} />
                    </div>
                  </section>
                </Reveal>
              );
            })}
            {!data.currencies.length && <Reveal><div className="hx-g hx-note"><b>No paid orders in the last 14 days</b><br />Sales appear here as soon as a customer pays.</div></Reveal>}

            {ex && (
              <Reveal>
                <div className="hx-kpis">
                  <div className="hx-g"><span className="hx-lbl">Visitors today</span><b><Count value={data.visitors.today} fmt={cnt} /></b><small>{data.visitors.sessions} in 7 days</small></div>
                  <div className="hx-g"><span className="hx-lbl">New customers</span><b><Count value={ex.customers.newThisMonth} fmt={cnt} /></b><small>{ex.customers.total} in total</small></div>
                  <div className="hx-g"><span className="hx-lbl">Cart to purchase</span><b><Count value={carts?.cartRecoveryRate ?? 0} fmt={(n) => `${(Math.round(n * 10) / 10).toFixed(1)}%`} /></b><small>{carts ? `${carts.cartsLeft} carts left unpaid` : "30 days"}</small></div>
                  <div className="hx-g"><span className="hx-lbl">Abandoned checkouts</span><b><Count value={ex.abandoned} fmt={cnt} /></b><small>started paying, left</small></div>
                  <div className="hx-g"><span className="hx-lbl">Gift cards owed</span><b className="sm">{ex.giftCards.balances.length ? ex.giftCards.balances.map((g) => money(g.balance, g.currency)).join(" · ") : "None"}</b><small>{ex.giftCards.count} active card{ex.giftCards.count === 1 ? "" : "s"}</small></div>
                </div>
              </Reveal>
            )}

            <div className="hx-three">
              <Reveal delay={0}><div className="hx-g hx-tile">
                <span className="hx-lbl">Visitors · last 7 days</span>
                <Ring center={`${data.visitors.conversion}%`} sub="bought" parts={[{ label: "Bought", v: data.visitors.purchases, color: "#3ddc97" }, { label: "Browsed only", v: Math.max(0, data.visitors.sessions - data.visitors.purchases), color: "rgba(255,255,255,.22)" }]} />
                <div className="hx-trio"><div><b><Count value={data.visitors.sessions} fmt={(n) => String(Math.round(n))} /></b><span>visits</span></div><div><b><Count value={data.visitors.today} fmt={(n) => String(Math.round(n))} /></b><span>today</span></div><div><b><Count value={data.visitors.purchases} fmt={(n) => String(Math.round(n))} /></b><span>orders</span></div></div>
                {can("analytics.view") && <Link href="/admin/reports?tab=geo" className="hx-more">Where visitors come from →</Link>}
              </div></Reveal>
              <Reveal delay={90}><div className="hx-g hx-tile">
                <span className="hx-lbl">Best sellers · last 7 days</span>
                <ul className="hx-bars">
                  {data.topProducts.slice(0, 5).map((p, i) => (
                    <li key={p.title} style={{ ["--i" as string]: i } as CSSProperties}>
                      <div><span title={p.title}>{p.title}</span><b>{p.quantity}</b></div>
                      <i><u style={{ width: `${(p.quantity / topMax) * 100}%` }} /></i>
                    </li>
                  ))}
                  {!data.topProducts.length && <li className="none">No sales this week yet.</li>}
                </ul>
                {can("analytics.view") && <Link href="/admin/reports?tab=products" className="hx-more">Product report →</Link>}
              </div></Reveal>
              <Reveal delay={180}><div className="hx-g hx-tile">
                <span className="hx-lbl">Stock health</span>
                {health ? (
                  <>
                    <Ring center={String(healthTotal)} sub="items" parts={[{ label: "Healthy", v: health.healthy, color: "#3ddc97" }, { label: "Running low", v: health.low, color: "#ffc247" }, { label: "Sold out", v: health.out, color: "#ff6b6b" }]} />
                    <div className="hx-key"><span><i style={{ background: "#3ddc97" }} />{health.healthy} healthy</span><span><i style={{ background: "#ffc247" }} />{health.low} low</span><span><i style={{ background: "#ff6b6b" }} />{health.out} sold out</span></div>
                  </>
                ) : <div className="hx-skel small"><i /></div>}
                <Link href="/admin/inventory" className="hx-more">Open inventory →</Link>
              </div></Reveal>
            </div>

            {(carts || geo) && (
              <div className="hx-two">
                {carts && (
                  <Reveal><div className="hx-g hx-tile">
                    <span className="hx-lbl">Shopping funnel · 30 days</span>
                    <Bars items={[["Visits", carts.funnel.visits], ["Added to cart", carts.funnel.addedToCart], ["Opened checkout", carts.funnel.landedOnCart], ["Started payment", carts.funnel.startedPayment], ["Paid", carts.funnel.purchased]].map(([l, v], i, a) => ({ label: l as string, value: v as number, note: `${v}${i ? ` · ${(a[i - 1][1] as number) ? Math.round(((v as number) / (a[i - 1][1] as number)) * 100) : 0}%` : ""}`, color: PAL[i % PAL.length] }))} />
                    <Link href="/admin/reports?tab=carts" className="hx-more">Why shoppers don&apos;t pay →</Link>
                  </div></Reveal>
                )}
                {geo && (
                  <Reveal delay={90}><div className="hx-g hx-tile">
                    <span className="hx-lbl">Top countries · 30 days</span>
                    <Bars empty="No located visits yet." items={geo.countries.slice(0, 6).map((c, i) => ({ label: <>{flag(c.country)} {cname(c.country)}</>, value: c.visits, note: `${c.visits} visits`, color: PAL[i % PAL.length] }))} />
                    <Link href="/admin/reports?tab=geo" className="hx-more">Open the visitor map →</Link>
                  </div></Reveal>
                )}
              </div>
            )}

            {ex && (
              <div className="hx-three">
                <Reveal><div className="hx-g hx-tile">
                  <span className="hx-lbl">Orders by status · 30 days</span>
                  <Ring center={String(ex.mix.status.reduce((a, x) => a + x.n, 0))} sub="orders" parts={ex.mix.status.map((x, i) => ({ label: x.label, v: x.n, color: STATUS_COLOR[x.label] ?? PAL[i % PAL.length] }))} />
                  <div className="hx-key">{ex.mix.status.map((x, i) => <span key={x.label}><i style={{ background: STATUS_COLOR[x.label] ?? PAL[i % PAL.length] }} />{x.n} {x.label.toLowerCase()}</span>)}</div>
                </div></Reveal>
                <Reveal delay={90}><div className="hx-g hx-tile">
                  <span className="hx-lbl">Where orders come from</span>
                  <Ring center={String(ex.mix.channel.reduce((a, x) => a + x.n, 0))} sub="paid" parts={ex.mix.channel.map((x, i) => ({ label: x.label, v: x.n, color: PAL[i % PAL.length] }))} />
                  <div className="hx-key">{ex.mix.channel.map((x, i) => <span key={x.label}><i style={{ background: PAL[i % PAL.length] }} />{x.n} {x.label.toLowerCase()}</span>)}</div>
                  {ex.mix.market.length > 1 && <Bars items={ex.mix.market.map((x, i) => ({ label: x.label, value: x.n, note: `${x.n} orders`, color: PAL[(i + 2) % PAL.length] }))} />}
                </div></Reveal>
                <Reveal delay={180}><div className="hx-g hx-tile">
                  <span className="hx-lbl">Customers · 30 days</span>
                  <Ring center={String(ex.customers.buyers)} sub="buyers" parts={[{ label: "Returning", v: ex.customers.returning, color: "#3ddc97" }, { label: "First order", v: Math.max(0, ex.customers.buyers - ex.customers.returning), color: "#f9d4a1" }]} />
                  <div className="hx-key"><span><i style={{ background: "#3ddc97" }} />{ex.customers.returning} returning</span><span><i style={{ background: "#f9d4a1" }} />{Math.max(0, ex.customers.buyers - ex.customers.returning)} first order</span></div>
                  {ex.customers.top.length > 0 && <Bars items={ex.customers.top.slice(0, 3).map((c) => ({ label: c.name, value: c.orders, note: `${c.orders} orders`, color: "#ffc247" }))} />}
                </div></Reveal>
              </div>
            )}

            {ex?.money[0] && (() => {
              const m = ex.money[0];
              const wmax = Math.max(1, ...m.weekday), hmax = Math.max(1, ...m.hour);
              return (
                <div className="hx-two">
                  <Reveal><div className="hx-g hx-tile">
                    <span className="hx-lbl">Busiest weekdays · {m.currency}</span>
                    <div className="hx-cols">{WEEKDAYS.map((l, i) => <div key={l} title={`${l}: ${money(m.weekday[i] ?? 0, m.currency)}`} style={{ ["--i" as string]: i } as CSSProperties}><i><u className={i >= 5 ? "we" : ""} style={{ height: `${Math.max(3, ((m.weekday[i] ?? 0) / wmax) * 100)}%` }} /></i><span>{l}</span></div>)}</div>
                  </div></Reveal>
                  <Reveal delay={90}><div className="hx-g hx-tile">
                    <span className="hx-lbl">Busiest hours · UTC</span>
                    <div className="hx-heat">{m.hour.map((v, h) => <i key={h} title={`${String(h).padStart(2, "0")}:00 · ${money(v, m.currency)}`} style={{ ["--a" as string]: Math.max(0.06, v / hmax), ["--i" as string]: h } as CSSProperties} />)}</div>
                    <div className="hx-axis"><span>00:00</span><span>12:00</span><span>23:00</span></div>
                  </div></Reveal>
                </div>
              );
            })()}

            <Reveal>
              <section className="hx-g hx-orders">
                <div className="hx-ohead"><span className="hx-lbl">Recent orders</span><Link href="/admin/orders">View all →</Link></div>
                <ul>
                  {data.recent.slice(0, 6).map((o, i) => { const [label, tone] = payTone(o); return (
                    <li key={o.id} style={{ ["--i" as string]: i } as CSSProperties} role="link" tabIndex={0} onClick={() => router.push(`/admin/orders/${o.id}`)} onKeyDown={(e) => { if (e.key === "Enter") router.push(`/admin/orders/${o.id}`); }}>
                      <span className="n"><b>#{o.number}</b><small>{ago(o.createdAt)} · {o.market}{o.channel === "in_store" ? " · in-store" : ""}</small></span>
                      <span className="c">{o.customer}</span>
                      <span className="s"><em className={`hx-pill ${tone}`}>{label}</em>{o.risk === "high" && <em className="hx-pill bad">High risk</em>}</span>
                      <b className="t">{money(o.total, o.currency)}</b>
                    </li>
                  ); })}
                  {!data.recent.length && <li className="none">No orders yet.</li>}
                </ul>
              </section>
            </Reveal>
          </>
        )}
      </div>
    </div>
  );
}
