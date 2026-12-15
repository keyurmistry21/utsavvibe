"use client";

// Shared building blocks for the Reports page: formatters, icons, help bubbles, KPI cards, tables, funnel, map, loading and error states.
import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { money } from "@/lib/api";
import { today, ymd } from "@/lib/dates";
import { useAdminMarket } from "@/lib/adminMarket";
import { WORLD_LAND } from "@/lib/worldLand";
import { useApi } from "./hooks";
import { DateRangePicker } from "./DateRangePicker";
import { Columns, Donut, HBars, HeatStrip, PALETTE } from "./Charts";

/* ---------- helpers ---------- */
export const PRE = [{ key: "today", label: "Today", days: 0 }, { key: "7d", label: "Last 7 days", days: 6 }, { key: "30d", label: "Last 30 days", days: 29 }, { key: "90d", label: "Last 90 days", days: 89 }] as const;
export const ago = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
export const secs = (s: number | null | undefined) => (s == null ? "–" : s < 60 ? `${Math.round(s)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`);
export const num = (n: number) => Math.round(n).toLocaleString();
export const dec1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
export const flag = (cc: string) => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 127397 + c.charCodeAt(0))) : "🌐");
let names: Intl.DisplayNames | null = null;
export const countryName = (cc: string) => { try { names ??= new Intl.DisplayNames(["en"], { type: "region" }); return names.of(cc) ?? cc; } catch { return cc; } };
export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useCountUp(target: number, ms = 750) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (reduced()) { setV(target); return; }
    let raf = 0, t0 = 0;
    const step = (t: number) => {
      if (!t0) t0 = t;
      const p = Math.min(1, (t - t0) / ms);
      setV(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

export const I = {
  home: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10",
  pin: "M12 21s7-6 7-11a7 7 0 10-14 0c0 5 7 11 7 11zM12 12a2.5 2.5 0 100-5 2.5 2.5 0 000 5z",
  pages: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7",
  box: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  cart: "M3 4h2l2.4 11h10.2L20 7H6M9 20a1 1 0 100-2 1 1 0 000 2zM17 20a1 1 0 100-2 1 1 0 000 2z",
  stock: "M4 7h16v13H4zM9 7V4h6v3M9 12h6",
  money: "M12 3v18M16 7.5C16 6 14.2 5 12 5S8 6 8 7.5 9.8 10 12 10.5s4 1.2 4 3S14.2 17 12 17s-4-1-4-2.5",
  refresh: "M20 11a8 8 0 10-2.3 5.7M20 5v6h-6",
  help: "M9.1 9a3 3 0 115.8 1c-.7 1.3-2.4 1.7-2.4 3M12 17h.01",
  info: "M12 8h.01M11 12h1v5h1",
  check: "M5 13l4 4L19 7",
  warn: "M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 001.7 3h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
  arrow: "M5 12h14M13 6l6 6-6 6",
};
export const Icon = ({ d, size = 18 }: { d: string; size?: number }) => <svg className="rp-ico" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path d={d} /></svg>;

export const TABS = [
  ["overview", "Overview", "The big picture", I.home, "Start here: the most important numbers, in plain words."],
  ["geo", "Visitors", "Where they come from", I.pin, "Which countries and cities visit your shop, and on which devices."],
  ["behaviour", "Pages", "What they look at", I.pages, "Which pages people open, how long they stay and where they leave."],
  ["products", "Products", "What people want", I.box, "Which products are viewed, liked, added to cart and bought."],
  ["carts", "Checkout", "Where they drop off", I.cart, "How many people add to cart, reach checkout and actually pay."],
  ["stock", "Stock", "What is sold out", I.stock, "What you have run out of, what is running low, and what is not selling."],
  ["sales", "Sales", "What you earned", I.money, "Money in: sales, discounts, refunds, best sellers and customers."],
] as const;
export type Tab = (typeof TABS)[number][0];

export const GLOSSARY: [string, string][] = [
  ["Visit", "One person opening your shop in a browser until they close it. If the same person comes back tomorrow, that is a new visit."],
  ["Time on site", "How long people are really looking at your shop. Time with the tab hidden, or when they stop moving or scrolling, is not counted."],
  ["Bounce rate", "The share of visits where the person looked at one page and left. Lower is better. Around 40–60% is common for online shops."],
  ["Exit rate", "Out of all the times a page was opened, how often it was the last page of the visit."],
  ["Added to cart", "Someone put a product in the basket. It does not mean they paid."],
  ["Checkout page", "Your cart page, where shoppers enter delivery details and choose how to pay."],
  ["Started payment", "The shopper pressed pay (card form or Stripe page). They may not have finished."],
  ["Unpaid checkout", "A shopper who entered their details and reached payment but never paid. If they ticked the reminder box, Marketing can email them."],
  ["Net sales", "Money from paid orders after tax. Tax is not your income, so it is left out."],
  ["Conversion", "The share of visits that ended in a purchase."],
];

/* ---------- small UI pieces ---------- */
export function Help({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="rp-help" onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-label="What does this mean?" aria-expanded={open} onClick={() => setOpen((o) => !o)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onMouseEnter={() => setOpen(true)}>?</button>
      {open && <span role="tooltip" className="rp-tip">{text}</span>}
    </span>
  );
}

export function Kpi({ label, value, fmt, text, note, tone, help, icon }: { label: string; value?: number; fmt?: (n: number) => string; text?: ReactNode; note?: string; tone?: "ok" | "warn" | "bad"; help?: string; icon?: string }) {
  const v = useCountUp(value ?? 0);
  return (
    <div className={`rp-kpi ${tone ?? ""}`}>
      <span>{icon && <Icon d={icon} size={15} />}{label}{help && <Help text={help} />}</span>
      <b>{text ?? (fmt ? fmt(v) : num(v))}</b>
      {note && <small>{note}</small>}
    </div>
  );
}

export function Card({ title, note, children, wide, help }: { title: string; note?: string; children: ReactNode; wide?: boolean; help?: string }) {
  return <section className={`card rp-card ${wide ? "wide" : ""}`}><header><h3>{title}{help && <Help text={help} />}</h3>{note && <p>{note}</p>}</header>{children}</section>;
}

export function Table({ head, rows, empty = "Nothing to show yet.", left = 1 }: { head: string[]; rows: ReactNode[][]; empty?: string; left?: number }) {
  if (!rows.length) return <Empty text={empty} />;
  return (
    <div className="rp-scroll"><table className="rp-tbl"><thead><tr>{head.map((h, i) => <th key={h} className={i >= left ? "r" : ""}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j >= left ? "r" : ""}>{c}</td>)}</tr>)}</tbody></table></div>
  );
}

export function Empty({ text }: { text: string }) { return <div className="rp-empty"><span aria-hidden="true">🗒️</span><p>{text}</p></div>; }

export type Tip = { tone: "good" | "warn" | "info"; text: ReactNode };
export function Takeaways({ tips, title = "What this tells you" }: { tips: Tip[]; title?: string }) {
  if (!tips.length) return null;
  return (
    <section className="rp-tips" aria-label={title}>
      <h3>{title}</h3>
      <ul>{tips.map((t, i) => <li key={i} className={t.tone} style={{ ["--i" as string]: i }}><span><Icon d={t.tone === "good" ? I.check : t.tone === "warn" ? I.warn : I.info} size={16} /></span><div>{t.text}</div></li>)}</ul>
    </section>
  );
}

export function Funnel({ steps }: { steps: { label: string; n: number; hint: string }[] }) {
  const max = Math.max(1, steps[0]?.n ?? 1);
  return (
    <div className="rp-funnel">
      {steps.map((s, i) => (
        <div key={s.label} className="rp-fstep" style={{ ["--i" as string]: i }}>
          <div className="rp-fhead"><span><b>{s.label}</b><small>{s.hint}</small></span><em>{num(s.n)}{i > 0 && <i>{pct(s.n, steps[i - 1].n)} of the step before</i>}</em></div>
          <div className="rp-ftrack"><div className="rp-fbar" style={{ width: `${Math.max(2, (s.n / max) * 100)}%`, background: `linear-gradient(90deg, ${PALETTE[i % PALETTE.length]}, ${PALETTE[i % PALETTE.length]}bb)` }} /></div>
        </div>
      ))}
    </div>
  );
}

export function Skeleton() { return <div className="rp-skel" aria-busy="true" aria-label="Loading report"><i /><i /><i /><i /></div>; }
export function Failed({ error, retry }: { error: string; retry: () => void }) {
  return <div className="rp-fail" role="alert"><span aria-hidden="true">⚠️</span><div><b>This report could not load</b><p>{error}</p></div><button type="button" className="primary" onClick={retry}>Try again</button></div>;
}
export function Load<T>({ r, children }: { r: { data: T | null | undefined; error: string | null | undefined; reload: () => void }; children: (d: T) => ReactNode }) {
  if (r.error) return <Failed error={r.error} retry={r.reload} />;
  if (!r.data) return <Skeleton />;
  return <>{children(r.data)}</>;
}

/** World map: land outlines, a pulsing glow per city (size = visits). */
export function WorldMap({ points }: { points: { lat: number | null; lng: number | null; city: string; country: string; visits: number }[] }) {
  const max = Math.max(1, ...points.map((p) => p.visits));
  return (
    <div className="rp-map">
      {!points.length && <div className="rp-map-empty"><b>No located visits in this period yet</b><span>Locations are recorded for new visits only, and visits from your own computer or office network can't be placed. Real visitors will appear here.</span></div>}
      <svg viewBox="0 6 360 144" role="img" aria-label="Map of where visitors are">
        <defs><radialGradient id="rpg"><stop offset="0" stopColor="#ffb347" stopOpacity=".95" /><stop offset="1" stopColor="#ec6733" stopOpacity="0" /></radialGradient></defs>
        {Array.from({ length: 9 }, (_, i) => <line key={`h${i}`} x1="0" x2="360" y1={i * 18 + 18} y2={i * 18 + 18} />)}
        {Array.from({ length: 19 }, (_, i) => <line key={`v${i}`} y1="6" y2="150" x1={i * 20} x2={i * 20} />)}
        <path className="land" d={WORLD_LAND} />
        <line className="eq" x1="0" x2="360" y1="90" y2="90" />
        {points.filter((p) => p.lat != null && p.lng != null).map((p, i) => {
          const r = 3 + (p.visits / max) * 11;
          return (
            <g key={i} transform={`translate(${(p.lng as number) + 180} ${90 - (p.lat as number)})`} className="rp-pt" style={{ ["--i" as string]: i }}>
              <circle r={r * 2} fill="url(#rpg)" /><circle r={r * 0.9} className="pulse" /><circle r={Math.max(1.4, r * 0.38)} className="dot" />
              <title>{`${p.city || countryName(p.country)} (${countryName(p.country)}): ${plural(p.visits, "visit")}`}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

