import { Router } from "express";
import { prisma } from "../db.js";
import { scopeCodes } from "../auth.js";
import { range, scopeWhere } from "./analytics.js";

// Admin reports (perm analytics.view). Visitor numbers come from first-party TrackEvent rows; sales numbers from paid orders.
// Money is only ever added within one currency. A "visit" is one browser session.
export const reportsRouter = Router();

type Req = Parameters<typeof scopeCodes>[0];
const MAX_EVENTS = 200_000;
const mkt = (req: Req) => (req.query.market ? String(req.query.market).toUpperCase() : null);
const top = <T,>(rows: T[], by: (r: T) => number, n = 15) => [...rows].sort((a, b) => by(b) - by(a)).slice(0, n);
const norm = (p: string) => p.replace(/^\/(uk|us|ca)(?=\/|$)/i, "") || "/";

// Loaded once per market/range and kept for a minute, so opening several report tabs (or the Overview, which reads five) scans the visits only once. `fresh` skips the cache.
type EventRow = Awaited<ReturnType<typeof prisma.trackEvent.findMany>>;
const eventCache = new Map<string, { at: number; ev: EventRow }>();
async function events(req: Req, q: Record<string, unknown>, types?: string[]) {
  const { from, to, days } = range(q);
  const code = mkt(req);
  const scope = scopeCodes(req);
  if (scope && code && !scope.includes(code)) throw Object.assign(new Error("An admin hasn't given you access to that market."), { status: 403 });
  const key = `${scope?.join(",") ?? "*"}|${code ?? ""}|${from.toISOString()}|${to.toISOString()}`;
  let hit = q.fresh ? undefined : eventCache.get(key);
  if (!hit || Date.now() - hit.at > 60_000) {
    const ev = await prisma.trackEvent.findMany({
      where: { createdAt: { gte: from, lte: to }, ...(code ? { market: code } : scope ? { market: { in: scope } } : {}) },
      orderBy: { createdAt: "asc" }, take: MAX_EVENTS,
    });
    hit = { at: Date.now(), ev };
    eventCache.set(key, hit);
    if (eventCache.size > 12) eventCache.delete(eventCache.keys().next().value as string);
  }
  const ev = types ? hit.ev.filter((e) => types.includes(e.type)) : hit.ev;
  return { ev, from, to, days, truncated: hit.ev.length >= MAX_EVENTS };
}

const titles = async (ids: string[]) => new Map((await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, handle: true, status: true } })).map((p) => [p.id, p]));

// ---- Geography: where visitors are, per country and city, and points for the map ----
reportsRouter.get("/geo", async (req, res) => {
  const { ev, days, truncated } = await events(req, req.query);
  type S = { country: string; region: string; city: string; lat: number | null; lng: number | null; device: string; views: number; secs: number; cart: boolean; buy: boolean };
  const sess = new Map<string, S>();
  for (const e of ev) {
    let s = sess.get(e.sessionId);
    if (!s) sess.set(e.sessionId, (s = { country: "", region: "", city: "", lat: null, lng: null, device: "", views: 0, secs: 0, cart: false, buy: false }));
    if (!s.country && e.country) Object.assign(s, { country: e.country, region: e.region, city: e.city, lat: e.lat, lng: e.lng });
    if (!s.device && e.device) s.device = e.device;
    if (e.type === "page_view") s.views++;
    else if (e.type === "page_leave") s.secs += e.durationSec ?? 0;
    else if (e.type === "add_to_cart") s.cart = true;
    else if (e.type === "purchase") s.buy = true;
  }
  const countries = new Map<string, { country: string; visits: number; views: number; secs: number; carts: number; purchases: number }>();
  const cities = new Map<string, { country: string; region: string; city: string; lat: number | null; lng: number | null; visits: number }>();
  const devices: Record<string, number> = {};
  let unknown = 0;
  for (const s of sess.values()) {
    devices[s.device || "unknown"] = (devices[s.device || "unknown"] ?? 0) + 1;
    if (!s.country) { unknown++; continue; }
    const c = countries.get(s.country) ?? { country: s.country, visits: 0, views: 0, secs: 0, carts: 0, purchases: 0 };
    c.visits++; c.views += s.views; c.secs += s.secs; if (s.cart) c.carts++; if (s.buy) c.purchases++;
    countries.set(s.country, c);
    const k = `${s.country}|${s.region}|${s.city}`;
    const ci = cities.get(k) ?? { country: s.country, region: s.region, city: s.city, lat: s.lat, lng: s.lng, visits: 0 };
    ci.visits++;
    cities.set(k, ci);
  }
  res.json({
    days, truncated, visits: sess.size, unknown, devices,
    countries: top([...countries.values()], (c) => c.visits, 60).map((c) => ({ ...c, avgSeconds: c.visits ? Math.round(c.secs / c.visits) : 0, pagesPerVisit: c.visits ? Math.round((c.views / c.visits) * 10) / 10 : 0 })),
    cities: top([...cities.values()], (c) => c.visits, 40),
    points: [...cities.values()].filter((c) => c.lat != null && c.lng != null).map((c) => ({ lat: c.lat, lng: c.lng, city: c.city, country: c.country, visits: c.visits })),
  });
});

// ---- Behaviour: pages, time on site, entry and exit pages, how people move between pages ----
reportsRouter.get("/behaviour", async (req, res) => {
  const { ev, days, truncated } = await events(req, req.query, ["page_view", "page_leave"]);
  const sess = new Map<string, { pages: string[]; secs: number }>();
  type Pg = { path: string; title: string; views: number; visitors: Set<string>; secs: number; timed: number; entries: number; exits: number };
  const pages = new Map<string, Pg>();
  const pg = (p: string, t: string) => {
    const k = norm(p);
    let x = pages.get(k);
    if (!x) pages.set(k, (x = { path: k, title: t, views: 0, visitors: new Set(), secs: 0, timed: 0, entries: 0, exits: 0 }));
    if (!x.title && t) x.title = t;
    return x;
  };
  const hours = Array(24).fill(0) as number[];
  const weekdays = Array(7).fill(0) as number[];
  for (const e of ev) {
    const s = sess.get(e.sessionId) ?? { pages: [], secs: 0 };
    sess.set(e.sessionId, s);
    if (e.type === "page_view") {
      const p = pg(e.path, e.title); p.views++; p.visitors.add(e.sessionId);
      if (s.pages[s.pages.length - 1] !== norm(e.path)) s.pages.push(norm(e.path));
      hours[e.createdAt.getUTCHours()]++; weekdays[e.createdAt.getUTCDay()]++;
    } else {
      const p = pg(e.path, e.title);
      if (e.durationSec != null) { p.secs += e.durationSec; p.timed++; s.secs += e.durationSec; }
    }
  }
  const flows = new Map<string, number>();
  let bounced = 0, totalPages = 0, totalSecs = 0, counted = 0;
  for (const s of sess.values()) {
    if (!s.pages.length) continue;
    counted++; totalPages += s.pages.length; totalSecs += s.secs;
    if (s.pages.length === 1) bounced++;
    pg(s.pages[0], "").entries++; pg(s.pages[s.pages.length - 1], "").exits++;
    for (let i = 0; i < s.pages.length - 1; i++) { const k = `${s.pages[i]}\t${s.pages[i + 1]}`; flows.set(k, (flows.get(k) ?? 0) + 1); }
  }
  const rows = [...pages.values()].map((p) => ({ path: p.path, title: p.title, views: p.views, visitors: p.visitors.size, avgSeconds: p.timed ? Math.round(p.secs / p.timed) : null, entries: p.entries, exits: p.exits, exitRate: p.views ? Math.round((p.exits / p.views) * 100) : 0 }));
  const title = (p: string) => pages.get(p)?.title || p;
  res.json({
    days, truncated, visits: counted,
    avgSessionSeconds: counted ? Math.round(totalSecs / counted) : 0,
    pagesPerVisit: counted ? Math.round((totalPages / counted) * 10) / 10 : 0,
    bounceRate: counted ? Math.round((bounced / counted) * 100) : 0,
    topPages: top(rows, (r) => r.views, 20),
    slowPages: top(rows.filter((r) => r.avgSeconds != null && r.views >= 3), (r) => r.avgSeconds ?? 0, 10),
    entryPages: top(rows.filter((r) => r.entries), (r) => r.entries, 10),
    exitPages: top(rows.filter((r) => r.exits), (r) => r.exits, 10),
    flows: top([...flows].map(([k, n]) => { const [a, b] = k.split("\t"); return { from: a, fromTitle: title(a), to: b, toTitle: title(b), count: n }; }), (f) => f.count, 15),
    hours, weekdays,
  });
});

// ---- Products: most viewed, most added to cart, most liked, most sold ----
reportsRouter.get("/products", async (req, res) => {
  const { ev, from, to, days, truncated } = await events(req, req.query, ["view_item", "add_to_cart", "wishlist_add"]);
  type P = { id: string; views: number; viewers: Set<string>; carts: number; units: number; likes: number; sold: number; revenue: Record<string, number> };
  const m = new Map<string, P>();
  const get = (id: string) => {
    let p = m.get(id);
    if (!p) m.set(id, (p = { id, views: 0, viewers: new Set(), carts: 0, units: 0, likes: 0, sold: 0, revenue: {} }));
    return p;
  };
  // views recorded before product ids existed: find the product from the page address (/products/<handle>)
  const handleOf = (path: string) => path.match(/\/products\/([^/]+)$/)?.[1] ?? "";
  const oldHandles = [...new Set(ev.filter((e) => e.type === "view_item" && !e.productId).map((e) => handleOf(e.path)).filter(Boolean))];
  const byHandle = new Map((oldHandles.length ? await prisma.product.findMany({ where: { handle: { in: oldHandles } }, select: { id: true, handle: true } }) : []).map((p) => [p.handle, p.id]));
  for (const e of ev) {
    const pid = e.productId || (e.type === "view_item" ? byHandle.get(handleOf(e.path)) ?? "" : "");
    if (!pid) continue;
    const p = get(pid);
    if (e.type === "view_item") { p.views++; p.viewers.add(e.sessionId); }
    else if (e.type === "add_to_cart") { p.carts++; p.units += e.qty ?? 1; }
    else p.likes++;
  }
  const where = await scopeWhere(req, mkt(req));
  const items = await prisma.orderItem.findMany({
    where: { variantId: { not: null }, order: { paymentStatus: "paid", createdAt: { gte: from, lte: to }, ...where } },
    select: { quantity: true, unitPrice: true, variant: { select: { productId: true } }, order: { select: { currency: true } } },
  });
  for (const i of items) {
    if (!i.variant) continue;
    const p = get(i.variant.productId);
    p.sold += i.quantity;
    p.revenue[i.order.currency] = (p.revenue[i.order.currency] ?? 0) + i.unitPrice * i.quantity;
  }
  const info = await titles([...m.keys()]);
  const rows = [...m.values()].map((p) => ({ id: p.id, title: info.get(p.id)?.title ?? "(deleted product)", handle: info.get(p.id)?.handle ?? "", views: p.views, viewers: p.viewers.size, carts: p.carts, units: p.units, likes: p.likes, sold: p.sold, revenue: p.revenue, viewToCart: p.viewers.size ? Math.round((p.carts / p.viewers.size) * 100) : 0 }));
  res.json({
    days, truncated,
    mostViewed: top(rows.filter((r) => r.views), (r) => r.views),
    mostAdded: top(rows.filter((r) => r.carts), (r) => r.units),
    mostLiked: top(rows.filter((r) => r.likes), (r) => r.likes),
    mostSold: top(rows.filter((r) => r.sold), (r) => r.sold),
    viewedNeverBought: top(rows.filter((r) => r.views >= 5 && !r.sold), (r) => r.views, 10),
    all: top(rows, (r) => r.views + r.sold * 5, 60),
  });
});

// ---- Carts and checkout: who added to cart, who reached the cart/checkout page, who started paying, who finished ----
reportsRouter.get("/carts", async (req, res) => {
  const { ev, from, to, days, truncated } = await events(req, req.query);
  type S = { added: boolean; units: number; landed: boolean; started: boolean; bought: boolean; products: Map<string, number>; day: string };
  const sess = new Map<string, S>();
  for (const e of ev) {
    let s = sess.get(e.sessionId);
    if (!s) sess.set(e.sessionId, (s = { added: false, units: 0, landed: false, started: false, bought: false, products: new Map(), day: e.createdAt.toISOString().slice(0, 10) }));
    if (e.type === "add_to_cart") { s.added = true; s.units += e.qty ?? 1; if (e.productId) s.products.set(e.productId, (s.products.get(e.productId) ?? 0) + (e.qty ?? 1)); }
    else if (e.type === "page_view" && /\/cart$/.test(e.path)) s.landed = true;
    else if (e.type === "begin_checkout") s.started = true;
    else if (e.type === "purchase") s.bought = true;
  }
  const f = { visits: sess.size, addedToCart: 0, landedOnCart: 0, startedPayment: 0, purchased: 0 };
  let unitsAdded = 0, unitsLeft = 0, leftCart = 0, leftBeforeCart = 0, leftOnCartPage = 0, startedNotPaid = 0;
  const left = new Map<string, number>();
  const daily = new Map<string, { date: string; carts: number; bought: number }>();
  for (const s of sess.values()) {
    if (s.added || s.landed || s.started || s.bought) f.addedToCart++;
    if (s.added) {
      unitsAdded += s.units;
      const d = daily.get(s.day) ?? { date: s.day, carts: 0, bought: 0 };
      d.carts++; if (s.bought) d.bought++;
      daily.set(s.day, d);
    }
    // each step counts everyone who got that far or further (a shopper may open a cart saved earlier without adding anything today)
    if (s.landed || s.started || s.bought) f.landedOnCart++;
    if (s.started || s.bought) f.startedPayment++;
    if (s.bought) f.purchased++;
    if (s.started && !s.bought) startedNotPaid++;
    if (s.added && !s.bought) {
      leftCart++; unitsLeft += s.units;
      if (!s.landed && !s.started) leftBeforeCart++; // added, never opened the cart or checkout page
      else if (s.landed && !s.started) leftOnCartPage++; // opened the cart or checkout page, never started paying
      for (const [id, n] of s.products) left.set(id, (left.get(id) ?? 0) + n);
    }
  }
  const where = await scopeWhere(req, mkt(req));
  const pend = { paymentStatus: "pending", status: { not: "cancelled" }, channel: "online", createdAt: { gte: from, lte: to }, ...where };
  const [abandoned, abandonedAll] = await Promise.all([
    prisma.order.findMany({ where: pend, orderBy: { createdAt: "desc" }, take: 40, select: { number: true, createdAt: true, total: true, currency: true, recoveryEmailAt: true, customer: { select: { email: true, name: true } }, items: { select: { title: true, quantity: true } }, market: { select: { code: true } } } }),
    prisma.order.groupBy({ by: ["currency"], where: pend, _count: true, _sum: { total: true } }),
  ]);
  const info = await titles([...left.keys()]);
  res.json({
    days, truncated, funnel: f,
    cartUnitsAdded: unitsAdded, cartsLeft: leftCart, unitsLeft,
    leftBeforeCart, leftOnCartPage, startedNotPaid,
    cartRecoveryRate: f.addedToCart ? Math.round((f.purchased / f.addedToCart) * 1000) / 10 : 0,
    leftBehind: top([...left].map(([id, units]) => ({ id, title: info.get(id)?.title ?? "(deleted product)", units })), (r) => r.units, 15),
    daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)),
    abandonedOrders: abandoned.map((o) => ({ number: o.number, at: o.createdAt, total: o.total, currency: o.currency, market: o.market.code, email: o.customer?.email ?? null, name: o.customer?.name ?? "", items: o.items.map((i) => `${i.quantity} × ${i.title}`), reminded: !!o.recoveryEmailAt })),
    abandonedTotals: abandonedAll.map((g) => ({ currency: g.currency, orders: g._count, value: g._sum.total ?? 0 })),
  });
});

// ---- Stock: sold out now, low stock, and what has stock but is not selling ----
reportsRouter.get("/stock", async (req, res) => {
  const code = mkt(req);
  const scope = scopeCodes(req);
  if (scope && code && !scope.includes(code)) return void res.status(403).json({ error: "An admin hasn't given you access to that market." });
  const marketWhere = code ? { market: { code } } : scope ? { market: { code: { in: scope } } } : {};
  const levels = await prisma.inventoryLevel.findMany({
    where: { variant: { product: { status: "active", trackInventory: true } }, ...marketWhere },
    select: { quantity: true, market: { select: { code: true } }, variant: { select: { id: true, title: true, sku: true, productId: true, product: { select: { title: true, continueSelling: true } } } } },
  });
  const since30 = new Date(Date.now() - 30 * 86400000), since90 = new Date(Date.now() - 90 * 86400000);
  const sold = await prisma.orderItem.findMany({ where: { variantId: { not: null }, order: { paymentStatus: "paid", createdAt: { gte: since90 } } }, select: { quantity: true, variant: { select: { productId: true } }, order: { select: { createdAt: true } } } });
  const soldBy = new Map<string, { d90: number; d30: number }>();
  for (const i of sold) {
    if (!i.variant) continue;
    const x = soldBy.get(i.variant.productId) ?? { d90: 0, d30: 0 };
    x.d90 += i.quantity;
    if (i.order.createdAt >= since30) x.d30 += i.quantity;
    soldBy.set(i.variant.productId, x);
  }
  const out = levels.filter((l) => l.quantity <= 0);
  const lowRows = levels.filter((l) => l.quantity > 0 && l.quantity <= 5);
  const demand = await prisma.trackEvent.groupBy({ by: ["productId", "type"], where: { createdAt: { gte: since30 }, type: { in: ["view_item", "add_to_cart"] }, productId: { in: [...new Set(out.map((l) => l.variant.productId))] } }, _count: true });
  const dm = new Map<string, { views: number; carts: number }>();
  for (const g of demand) {
    const x = dm.get(g.productId) ?? { views: 0, carts: 0 };
    if (g.type === "view_item") x.views = g._count; else x.carts = g._count;
    dm.set(g.productId, x);
  }
  const row = (l: (typeof levels)[number]) => ({
    product: l.variant.product.title, variant: l.variant.title === "Default" ? "" : l.variant.title, sku: l.variant.sku, market: l.market.code, quantity: l.quantity,
    sold30: soldBy.get(l.variant.productId)?.d30 ?? 0, views30: dm.get(l.variant.productId)?.views ?? 0, carts30: dm.get(l.variant.productId)?.carts ?? 0, canOversell: l.variant.product.continueSelling,
  });
  const stockByProduct = new Map<string, { title: string; units: number }>();
  for (const l of levels) {
    const x = stockByProduct.get(l.variant.productId) ?? { title: l.variant.product.title, units: 0 };
    x.units += Math.max(0, l.quantity);
    stockByProduct.set(l.variant.productId, x);
  }
  res.json({
    tracked: levels.length, soldOutCount: out.length, lowCount: lowRows.length,
    soldOut: top(out.map(row), (r) => r.views30 + r.carts30 * 5 + r.sold30 * 10, 60),
    low: lowRows.map(row).sort((a, b) => a.quantity - b.quantity).slice(0, 40),
    notSelling: top([...stockByProduct].filter(([id, v]) => v.units > 0 && !soldBy.has(id)).map(([id, v]) => ({ id, product: v.title, units: v.units })), (r) => r.units, 25),
  });
});

// ---- Sales: what sold, where, with which discounts, refunds, and who buys ----
reportsRouter.get("/sales", async (req, res) => {
  const { from, to, days } = range(req.query);
  const where = await scopeWhere(req, mkt(req));
  const orders = await prisma.order.findMany({
    where: { paymentStatus: { in: ["paid", "refunded"] }, createdAt: { gte: from, lte: to }, ...where },
    select: { total: true, tax: true, shipping: true, discount: true, discountCode: true, refundedAmount: true, currency: true, paymentMethod: true, channel: true, customerId: true, market: { select: { code: true } }, customer: { select: { email: true, name: true } }, items: { select: { title: true, quantity: true, unitPrice: true } } },
  });
  const ids = [...new Set(orders.map((o) => o.customerId).filter((x): x is string => !!x))];
  const earlier = ids.length ? await prisma.order.findMany({ where: { paymentStatus: "paid", createdAt: { lt: from }, customerId: { in: ids } }, select: { customerId: true }, distinct: ["customerId"] }) : [];
  const returning = new Set(earlier.map((e) => e.customerId));
  type C = { currency: string; orders: number; gross: number; tax: number; shipping: number; discounts: number; refunds: number; units: number; newCustomers: Set<string>; repeatCustomers: Set<string> };
  const cur: Record<string, C> = {};
  const prod: Record<string, { title: string; currency: string; units: number; revenue: number }> = {};
  const byMarket: Record<string, { market: string; currency: string; orders: number; sales: number }> = {};
  const codes: Record<string, { code: string; currency: string; uses: number; discount: number }> = {};
  const pay: Record<string, { method: string; currency: string; orders: number; sales: number }> = {};
  const custs: Record<string, { email: string; name: string; currency: string; orders: number; spent: number }> = {};
  for (const o of orders) {
    const c = (cur[o.currency] ??= { currency: o.currency, orders: 0, gross: 0, tax: 0, shipping: 0, discounts: 0, refunds: 0, units: 0, newCustomers: new Set(), repeatCustomers: new Set() });
    c.orders++; c.gross += o.total; c.tax += o.tax; c.shipping += o.shipping; c.discounts += o.discount; c.refunds += o.refundedAmount;
    const net = o.total - o.tax;
    if (o.customerId) (returning.has(o.customerId) ? c.repeatCustomers : c.newCustomers).add(o.customerId);
    for (const i of o.items) {
      c.units += i.quantity;
      const p = (prod[`${i.title}|${o.currency}`] ??= { title: i.title, currency: o.currency, units: 0, revenue: 0 });
      p.units += i.quantity; p.revenue += i.unitPrice * i.quantity;
    }
    const m = (byMarket[`${o.market.code}|${o.currency}`] ??= { market: o.market.code, currency: o.currency, orders: 0, sales: 0 });
    m.orders++; m.sales += net;
    if (o.discountCode) {
      const d = (codes[`${o.discountCode}|${o.currency}`] ??= { code: o.discountCode, currency: o.currency, uses: 0, discount: 0 });
      d.uses++; d.discount += o.discount;
    }
    const method = o.channel === "in_store" ? `${o.paymentMethod ?? "in-store"} (in store)` : o.paymentMethod ?? "stripe";
    const py = (pay[`${method}|${o.currency}`] ??= { method, currency: o.currency, orders: 0, sales: 0 });
    py.orders++; py.sales += net;
    if (o.customer?.email) {
      const cu = (custs[`${o.customer.email}|${o.currency}`] ??= { email: o.customer.email, name: o.customer.name, currency: o.currency, orders: 0, spent: 0 });
      cu.orders++; cu.spent += net;
    }
  }
  res.json({
    days,
    totals: Object.values(cur).map((c) => ({ currency: c.currency, orders: c.orders, gross: c.gross, net: c.gross - c.tax, tax: c.tax, shipping: c.shipping, discounts: c.discounts, refunds: c.refunds, units: c.units, aov: c.orders ? Math.round((c.gross - c.tax) / c.orders) : 0, unitsPerOrder: c.orders ? Math.round((c.units / c.orders) * 10) / 10 : 0, newCustomers: c.newCustomers.size, repeatCustomers: c.repeatCustomers.size, refundRate: c.gross ? Math.round((c.refunds / c.gross) * 1000) / 10 : 0 })),
    products: top(Object.values(prod), (p) => p.revenue, 20),
    markets: top(Object.values(byMarket), (m) => m.sales, 10),
    discountCodes: top(Object.values(codes), (d) => d.uses, 15),
    paymentMethods: top(Object.values(pay), (p) => p.sales, 10),
    topCustomers: top(Object.values(custs), (c) => c.spent, 15),
  });
});
