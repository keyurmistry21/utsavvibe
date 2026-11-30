import { csvCell } from "../csv.js";
import { buildNotice, invoicePdf, invoiceNumber, loadNoticeOrder, NOTICE_KIND, NOTICE_TYPES, pickupPlace, type NoticeType } from "../notices.js";
import { sendMail } from "../mail.js";
import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma, parseJson } from "../db.js";
import { previewEmail, sendOrderConfirmation } from "../orderEmails.js";
import { releaseForOrder } from "../giftCards.js";
import { orderLimits, orderScopeParam, requirePerm, scopeCodes, scopeLocations } from "../auth.js";
import { emitOrder } from "../webhooks.js";
import { audit } from "../audit.js";
import { stripe } from "../stripe.js";
import { adjustStock, adjustLocationStock, canSell, shouldDecrement, takeStock, allocateSale } from "../stock.js";
import { priceTotals, taxRateFor, taxBreakdownFor } from "../money.js";

export const ordersRouter = Router();
ordersRouter.param("id", orderScopeParam);

const include = { items: true, customer: true, market: { include: { regions: true } }, refunds: { orderBy: { createdAt: "desc" } } } as const;
const shape = (o: any) => ({
  ...o,
  tags: parseJson<string[]>(o.tags, []),
  shippingAddress: parseJson(o.shippingAddress, {}),
  taxBreakdown: parseJson<{ name: string; amount: number }[]>(o.taxBreakdown ?? "[]", []),
  market: o.market && { ...o.market, countries: parseJson(o.market.countries, []) },
});

// Same filters for the list and the CSV export: status, payment, channel, market, location, and a date range.
function orderWhere(req: Parameters<typeof scopeCodes>[0]) {
  const { status, paymentStatus, marketId, market, channel, location, from, to } = req.query as Record<string, string | undefined>;
  const scope = scopeCodes(req); // staff limited to some markets only ever see those
  const day = (v?: string, end = false) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T${end ? "23:59:59.999" : "00:00:00"}`) : undefined);
  const gte = day(from), lte = day(to, true);
  return {
    // drafts live under /drafts or ?status=draft; they are not orders yet
    status: status ? status : { not: "draft" },
    ...(paymentStatus && { paymentStatus }),
    ...((channel === "online" || channel === "in_store") && { channel }),
    ...(location && { locationId: location }),
    AND: orderLimits(req), // assigned locations, and for Sellers only their own orders
    ...(marketId && { marketId }),
    ...(market ? { market: { code: scope && !scope.includes(market.toUpperCase()) ? "-" : market.toUpperCase() } } : scope ? { market: { code: { in: scope } } } : {}),
    ...((gte || lte) && { createdAt: { ...(gte && { gte }), ...(lte && { lte }) } }),
  };
}

const orderSortQuery = z.object({
  sort: z.enum(["date", "number", "payment", "status", "total"]).default("date"),
  dir: z.enum(["asc", "desc"]).default("desc"),
});

function listOrder(query: Parameters<typeof orderWhere>[0]["query"]): Prisma.OrderOrderByWithRelationInput[] {
  const { sort, dir } = orderSortQuery.parse(query);
  const fields = { date: "createdAt", number: "number", payment: "paymentStatus", status: "status", total: "total" } as const;
  // Keep totals in the same currency together so the numbers are comparable.
  const order: Prisma.OrderOrderByWithRelationInput[] = sort === "total" ? [{ currency: "asc" }] : [];
  order.push({ [fields[sort]]: dir }, { id: dir });
  return order;
}

ordersRouter.get("/", async (req, res) => {
  const orders = await prisma.order.findMany({ where: orderWhere(req), include, orderBy: listOrder(req.query), take: 200 });
  res.json(orders.map(shape));
});

// Locations the signed-in staff member can filter by.
ordersRouter.get("/locations", async (req, res) => {
  const scope = scopeLocations(req);
  const rows = await prisma.location.findMany({ where: { active: true, ...(scope ? { id: { in: scope } } : {}) }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, name: true } });
  res.json(rows);
});

// CSV of the orders the filters match (one row per order). Amounts are in the order's own currency, never mixed.
ordersRouter.get("/export.csv", async (req, res) => {
  requirePerm(req, "orders.export");
  const orders = await prisma.order.findMany({ where: orderWhere(req), include, orderBy: listOrder(req.query), take: 5000 });
  const head = ["Order", "Date", "Customer", "Email", "Market", "Currency", "Channel", "Location", "Items", "Subtotal", "Discount", "Shipping", "Tax", "Total", "Refunded", "Payment", "Status", "Tags"];
  const m = (n: number) => (n / 100).toFixed(2);
  const lines = orders.map((o: any) => [
    o.number, o.createdAt.toISOString(), o.customer?.name ?? "", o.customer?.email ?? "", o.market?.code ?? "", o.currency, o.channel === "in_store" ? "In-store" : "Online", o.locationName ?? "",
    o.items.reduce((n: number, i: any) => n + i.quantity, 0), m(o.subtotal), m(o.discount ?? 0), m(o.shipping), m(o.tax), m(o.total), m(o.refundedAmount ?? 0), o.paymentStatus, o.status, parseJson<string[]>(o.tags, []).join(", "),
  ].map(csvCell).join(","));
  res.setHeader("content-type", "text/csv; charset=utf-8");
  res.setHeader("content-disposition", `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send("\uFEFF" + [head.map(csvCell).join(","), ...lines].join("\r\n"));
});

// A custom period (YYYY-MM-DD to YYYY-MM-DD, both days included) wins over the preset range.
function dayRange(from?: string, to?: string) {
  const ok = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (!ok(from) && !ok(to)) return null;
  return { ...(ok(from) && { gte: new Date(`${from}T00:00:00`) }), ...(ok(to) && { lte: new Date(`${to}T23:59:59.999`) }) };
}

// Numbers above the order list: orders, items, sales and refunds for a period. Sales are kept per currency, never added across markets.
ordersRouter.get("/stats/summary", async (req, res) => {
  const { range, market, channel, location, from, to } = req.query as Record<string, string | undefined>;
  const scope = scopeCodes(req);
  const now = new Date();
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  if (range === "7d") start.setDate(start.getDate() - 6);
  else if (range === "30d") start.setDate(start.getDate() - 29);
  else if (range === "90d") start.setDate(start.getDate() - 89);
  else if (range === "year") { start.setMonth(0, 1); }
  const orders = await prisma.order.findMany({
    where: {
      status: { notIn: ["draft"] }, createdAt: dayRange(from, to) ?? { gte: start },
      ...((channel === "online" || channel === "in_store") && { channel }),
      ...(location && { locationId: location }),
      AND: orderLimits(req),
      ...(market ? { market: { code: scope && !scope.includes(market.toUpperCase()) ? "-" : market.toUpperCase() } } : scope ? { market: { code: { in: scope } } } : {}),
    },
    select: { status: true, paymentStatus: true, currency: true, total: true, refundedAmount: true, items: { select: { quantity: true } } },
  });
  const money = new Map<string, { sales: number; refunds: number }>();
  let items = 0, fulfilled = 0, toFulfil = 0;
  for (const o of orders) {
    items += o.items.reduce((a, i) => a + i.quantity, 0);
    if (o.status === "fulfilled") fulfilled++;
    if (o.status === "open" && o.paymentStatus === "paid") toFulfil++;
    if (o.paymentStatus === "paid" || o.paymentStatus === "refunded" || o.paymentStatus === "partially_refunded") {
      const m = money.get(o.currency) ?? { sales: 0, refunds: 0 };
      m.sales += o.total; m.refunds += o.refundedAmount ?? 0; money.set(o.currency, m);
    }
  }
  res.json({ orders: orders.length, items, fulfilled, toFulfil, money: [...money].map(([currency, v]) => ({ currency, ...v })) });
});

// ---- Customer notices from the Orders list: reminder, pickup ready, delivered, invoice (PDF) ----
const noticeType = z.enum(["reminder", "pickup", "delivered", "invoice"]);

// What was already sent, per order and notice (latest time), so the list can show it and a second send needs a deliberate "send again".
ordersRouter.get("/notices", async (req, res) => {
  const ids = String(req.query.ids ?? "").split(",").filter(Boolean).slice(0, 200);
  const rows = await prisma.emailLog.findMany({ where: { orderId: { in: ids }, status: "sent", kind: { in: Object.values(NOTICE_KIND) } }, orderBy: { createdAt: "desc" } });
  const out: Record<string, Partial<Record<NoticeType, string>>> = {};
  for (const r of rows) {
    const t = NOTICE_TYPES.find((x) => NOTICE_KIND[x] === r.kind)!;
    ((out[r.orderId!] ??= {})[t] ??= r.createdAt.toISOString());
  }
  res.json(out);
});

ordersRouter.post("/notify", async (req, res) => {
  const d = z.object({ ids: z.array(z.string()).min(1).max(100), type: noticeType, force: z.boolean().default(false) }).parse(req.body);
  const allowed = new Set((await prisma.order.findMany({ where: { id: { in: d.ids }, ...orderWhere(req) }, select: { id: true } })).map((o) => o.id)); // market and location limits apply
  const results: { id: string; number: number | null; status: "sent" | "failed" | "skipped" | "no_email" | "already_sent" | "not_allowed"; error?: string }[] = [];
  for (const id of d.ids) {
    if (!allowed.has(id)) { results.push({ id, number: null, status: "not_allowed" }); continue; }
    const o = await loadNoticeOrder(id);
    if (!o) { results.push({ id, number: null, status: "not_allowed" }); continue; }
    if (!o.customer?.email) { results.push({ id, number: o.number, status: "no_email" }); continue; }
    if (!d.force && (await prisma.emailLog.count({ where: { orderId: id, kind: NOTICE_KIND[d.type], status: "sent" } }))) { results.push({ id, number: o.number, status: "already_sent" }); continue; }
    const m = await buildNotice(o, d.type);
    const r = await sendMail({ to: o.customer.email, kind: NOTICE_KIND[d.type] as "invoice", orderId: id, ...m });
    results.push({ id, number: o.number, status: r.status, error: r.error });
  }
  await audit(req, "order_notices_sent", `${d.type} to ${results.filter((r) => r.status === "sent").length} of ${d.ids.length} orders`);
  res.json({ results });
});

ordersRouter.get("/:id", async (req, res) => {
  const o = await prisma.order.findUnique({ where: { id: req.params.id }, include });
  if (!o) return void res.status(404).json({ error: "not found" });
  res.json(shape(o));
});

// HTML of the notice exactly as the customer gets it (logo shown inline), without sending.
ordersRouter.get("/:id/notice-preview", async (req, res) => {
  const t = noticeType.parse(req.query.type);
  const o = await loadNoticeOrder(req.params.id);
  if (!o) return void res.status(404).json({ error: "not found" });
  const m = await buildNotice(o, t);
  const logo = (await import("node:fs")).readFileSync((await import("node:path")).resolve(process.cwd(), "assets", "utsavvibe-logo.png")).toString("base64");
  res.json({ to: o.customer?.email ?? null, subject: m.subject, html: m.html.replace("cid:logo", `data:image/png;base64,${logo}`), attachment: t === "invoice" ? `Invoice-${invoiceNumber(o)}.pdf` : null });
});

ordersRouter.get("/:id/invoice.pdf", async (req, res) => {
  const o = await loadNoticeOrder(req.params.id);
  if (!o) return void res.status(404).json({ error: "not found" });
  const pdf = await invoicePdf(o, await pickupPlace(o));
  res.setHeader("content-type", "application/pdf");
  res.setHeader("content-disposition", `attachment; filename="Invoice-${invoiceNumber(o)}.pdf"`);
  res.send(pdf);
});

ordersRouter.get("/:id/emails", async (req, res) => {
  res.json(await prisma.emailLog.findMany({ where: { orderId: req.params.id }, orderBy: { createdAt: "desc" }, take: 50 }));
});

ordersRouter.post("/:id/resend-confirmation", async (req, res) => {
  const o = await prisma.order.findUnique({ where: { id: req.params.id } });
  if (!o) return void res.status(404).json({ error: "not found" });
  if (o.paymentStatus !== "paid") return void res.status(409).json({ error: "Only paid orders have a confirmation" });
  const r = await sendOrderConfirmation(o.id, { force: true });
  if (r.status === "no_email") return void res.status(400).json({ error: "This order has no customer email" });
  if (r.status !== "sent") return void res.status(502).json({ error: ("error" in r && r.error) || "Could not send the email" });
  res.json({ sent: true });
});

// HTML preview of what the customer would receive (works even without SMTP configured).
ordersRouter.get("/:id/email-preview", async (req, res) => {
  const kind = req.query.kind === "payment_link" ? "payment_link" : "order_confirmation";
  const m = await previewEmail(req.params.id, kind);
  if (!m) return void res.status(404).json({ error: "not found" });
  res.json({ subject: m.subject, html: m.html });
});

ordersRouter.patch("/:id", async (req, res) => {
  const d = z
    .object({
      status: z.enum(["open", "fulfilled", "cancelled"]).optional(),
      notes: z.string().optional(),
      tags: z.array(z.string()).optional(),
      carrier: z.string().nullable().optional(),
      trackingNumber: z.string().nullable().optional(),
      trackingUrl: z.string().nullable().optional(),
      packageWeightG: z.number().int().min(0).nullable().optional(),
    })
    .parse(req.body);
  const current = await prisma.order.findUnique({ where: { id: req.params.id } });
  if (!current) return void res.status(404).json({ error: "not found" });
  if (current.status === "draft") return void res.status(409).json({ error: "draft orders are edited under Drafts" });
  if (d.status === "fulfilled" && current.paymentStatus !== "paid") return void res.status(409).json({ error: "only paid orders can be fulfilled" });
  if (d.status === "cancelled" && current.status !== "cancelled") requirePerm(req, "orders.cancel"); // before anything changes

  const o = await prisma.order.update({
    where: { id: req.params.id },
    data: {
      ...d,
      tags: d.tags && JSON.stringify(d.tags),
      ...(d.status === "fulfilled" && !current.shippedAt ? { shippedAt: new Date() } : {}),
      ...(d.status === "open" ? { shippedAt: null } : {}),
    },
    include,
  });
  if (d.status === "cancelled" && current.status !== "cancelled") {
    await releaseForOrder(o.id); // gift card money goes back on the card
    void emitOrder("order.cancelled", o.id);
    await audit(req, "order_cancelled", `#${o.number}`);
  }
  if (d.status === "fulfilled" && current.status !== "fulfilled") void emitOrder("order.fulfilled", o.id);
  res.json(shape(o));
});

// ---- Edit an order that is still open and unpaid: add or remove products. Stock follows, totals are recalculated. ----
const bad = (msg: string, status = 400) => Object.assign(new Error(msg), { status });
async function reprice(tx: Prisma.TransactionClient, orderId: string) {
  const o = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, customer: true, market: { include: { regions: true } } } });
  const subtotal = o.items.reduce((n, i) => n + i.unitPrice * i.quantity, 0);
  const taxable = o.items.filter((i) => i.taxable).reduce((n, i) => n + i.unitPrice * i.quantity, 0);
  const region = (parseJson<Record<string, string>>(o.shippingAddress, {}).region ?? "") || undefined;
  const t = priceTotals({ exempt: o.customer?.taxExempt, subtotal, taxableSubtotal: taxable, discount: o.discount, taxRateBps: taxRateFor(o.market, region), inclusive: o.market.taxInclusive, shipping: o.shipping });
  return tx.order.update({ where: { id: orderId }, data: { subtotal, discount: t.discount, tax: t.tax, total: t.total, taxBreakdown: taxBreakdownFor(o.market, region, t.tax) }, include });
}
function assertEditable(o: { status: string; paymentStatus: string }) {
  if (o.status !== "open") throw bad("Only open orders can be edited", 409);
  if (o.paymentStatus !== "pending") throw bad("This order is already paid. Refund it or create a new order for the extra items.", 409);
}

ordersRouter.post("/:id/items", async (req, res) => {
  requirePerm(req, "orders.manage");
  const d = z.object({ variantId: z.string(), quantity: z.number().int().min(1).max(999) }).parse(req.body);
  const cur = await prisma.order.findUnique({ where: { id: req.params.id } });
  if (!cur) return void res.status(404).json({ error: "not found" });
  assertEditable(cur);
  const order = await prisma.$transaction(async (tx) => {
    const v = await tx.variant.findUnique({ where: { id: d.variantId }, include: { product: true, prices: { where: { marketId: cur.marketId } } } });
    if (!v) throw bad("product not found", 404);
    if (v.product.isGiftCard) throw bad("Gift cards can't be added to an existing order");
    const unitPrice = v.prices[0]?.amount;
    if (unitPrice == null) throw bad(`"${v.product.title}" has no price in this market`);
    if (!canSell(v.product, v.inventory, d.quantity)) throw bad(`insufficient stock for ${v.product.title}`, 409);
    if (shouldDecrement(v.product)) { await takeStock(tx, v.id, d.quantity, cur.marketId); await allocateSale(tx, v.id, d.quantity, cur.marketId, cur.locationId); }
    const line = await tx.orderItem.findFirst({ where: { orderId: cur.id, variantId: v.id, unitPrice } });
    if (line) await tx.orderItem.update({ where: { id: line.id }, data: { quantity: line.quantity + d.quantity } });
    else await tx.orderItem.create({ data: { orderId: cur.id, variantId: v.id, title: v.title === "Default" ? v.product.title : `${v.product.title} — ${v.title}`, quantity: d.quantity, unitPrice, taxable: v.product.chargeTax, physical: v.product.physical, weightG: v.weightG } });
    return reprice(tx, cur.id);
  });
  await audit(req, "order_item_added", `#${order.number}`);
  res.json(shape(order));
});

ordersRouter.delete("/:id/items/:itemId", async (req, res) => {
  requirePerm(req, "orders.manage");
  const cur = await prisma.order.findUnique({ where: { id: req.params.id }, include: { items: true } });
  if (!cur) return void res.status(404).json({ error: "not found" });
  assertEditable(cur);
  const item = cur.items.find((i) => i.id === req.params.itemId);
  if (!item) return void res.status(404).json({ error: "item not found" });
  if (cur.items.length < 2) throw bad("An order needs at least one item. Cancel the order instead.", 409);
  const order = await prisma.$transaction(async (tx) => {
    if (item.variantId) {
      const v = await tx.variant.findUnique({ where: { id: item.variantId }, include: { product: { select: { trackInventory: true, continueSelling: true } } } });
      if (v && shouldDecrement(v.product)) { if (cur.locationId) await adjustLocationStock(tx, item.variantId, cur.locationId, item.quantity); else await adjustStock(tx, item.variantId, cur.marketId, item.quantity); } // back on the shelf
    }
    await tx.orderItem.delete({ where: { id: item.id } });
    return reprice(tx, cur.id);
  });
  await audit(req, "order_item_removed", `#${order.number}`);
  res.json(shape(order));
});

// Payment arrived later (order was created with payment pending): record it. Stock was already taken when the order was created.
ordersRouter.post("/:id/mark-paid", async (req, res) => {
  requirePerm(req, "orders.manage");
  const { method, notify } = z.object({ method: z.enum(["cash", "bank_transfer", "other"]), notify: z.boolean().default(false) }).parse(req.body);
  const cur = await prisma.order.findUnique({ where: { id: req.params.id } });
  if (!cur) return void res.status(404).json({ error: "not found" });
  if (cur.status !== "open" || cur.paymentStatus !== "pending") return void res.status(409).json({ error: "Only open orders waiting for payment can be marked as paid" });
  const o = await prisma.order.update({ where: { id: cur.id }, data: { paymentStatus: "paid", paymentMethod: method }, include });
  if (cur.stripeSessionId) await stripe().checkout.sessions.expire(cur.stripeSessionId).catch(() => {});
  await audit(req, "order_marked_paid", `#${o.number} (${method})`);
  if (notify && o.customer?.email) await sendOrderConfirmation(o.id).catch(() => {});
  res.json(shape(o));
});

// ---- Refunds and returns ----
// Stripe-paid orders are refunded through Stripe (the money goes back to the card); cash, bank transfer and gift card orders
// are recorded as a manual refund (staff hand the money back). Items can be returned to stock in the same step.
const refundInput = z.object({
  amount: z.number().int().min(1),
  reason: z.string().trim().max(300).default(""),
  restock: z.array(z.object({ itemId: z.string(), quantity: z.number().int().min(1).max(999) })).default([]),
});

ordersRouter.post("/:id/refund", async (req, res) => {
  requirePerm(req, "orders.refund");
  const d = refundInput.parse(req.body);
  const o = await prisma.order.findUnique({ where: { id: req.params.id }, include: { items: true, customer: true, market: true } });
  if (!o) return void res.status(404).json({ error: "not found" });
  if (o.paymentStatus !== "paid") return void res.status(409).json({ error: o.paymentStatus === "refunded" ? "This order is already fully refunded" : "Only paid orders can be refunded" });
  const left = o.total - o.refundedAmount;
  if (d.amount > left) return void res.status(400).json({ error: `You can refund at most ${(left / 100).toFixed(2)} ${o.currency}` });

  // returning items: only lines of this order, never more than were bought
  const back: { itemId: string; title: string; quantity: number; variantId: string; track: boolean }[] = [];
  for (const r of d.restock) {
    const it = o.items.find((i) => i.id === r.itemId);
    if (!it || !it.variantId) return void res.status(400).json({ error: "That item can't be returned to stock" });
    if (r.quantity > it.quantity) return void res.status(400).json({ error: `Only ${it.quantity} of ${it.title} were bought` });
    const v = await prisma.variant.findUnique({ where: { id: it.variantId }, include: { product: { select: { trackInventory: true } } } });
    back.push({ itemId: it.id, title: it.title, quantity: r.quantity, variantId: it.variantId, track: !!v?.product.trackInventory });
  }

  let stripeRefundId: string | null = null;
  const viaStripe = o.paymentMethod === "stripe" && !!o.stripePaymentIntentId;
  if (viaStripe) {
    const stripeShare = o.total - o.giftCardAmount; // the part of the total that was charged to the card
    if (d.amount + o.refundedAmount > stripeShare && o.giftCardAmount > 0) return void res.status(400).json({ error: "Part of this order was paid by gift card. Refund the card part here and adjust the gift card under Gift cards." });
    try {
      const r = await stripe().refunds.create({ payment_intent: o.stripePaymentIntentId!, amount: d.amount, reason: "requested_by_customer", metadata: { orderId: o.id } }, { idempotencyKey: `refund-${o.id}-${o.refundedAmount}-${d.amount}` });
      stripeRefundId = r.id;
    } catch (e) {
      return void res.status(502).json({ error: `Stripe could not refund: ${(e as Error).message}` });
    }
  }

  const user = (req as any).user as { email: string } | undefined;
  const full = o.refundedAmount + d.amount >= o.total;
  await prisma.$transaction(async (tx) => {
    await tx.orderRefund.create({ data: { orderId: o.id, amount: d.amount, method: viaStripe ? "stripe" : "manual", reason: d.reason, restocked: JSON.stringify(back.map((b) => ({ title: b.title, quantity: b.quantity }))), stripeRefundId, createdByEmail: user?.email ?? "" } });
    await tx.order.update({ where: { id: o.id }, data: { refundedAmount: { increment: d.amount }, ...(full ? { paymentStatus: "refunded" } : {}) } });
    // returned items go back to the location that sent them out (else just to the market)
    for (const b of back) if (b.track) { if (o.locationId) await adjustLocationStock(tx, b.variantId, o.locationId, b.quantity); else await adjustStock(tx, b.variantId, o.marketId, b.quantity); }
  });
  await audit(req, "order_refunded", `order #${o.number} ${(d.amount / 100).toFixed(2)} ${o.currency}${viaStripe ? " via Stripe" : " manually"}`);
  if (full) void emitOrder("order.refunded", o.id);
  const fresh = await prisma.order.findUnique({ where: { id: o.id }, include });
  res.json(shape(fresh));
});
