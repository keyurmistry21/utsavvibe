import { partialPayment } from "../emails.js";
import { csvCell } from "../csv.js";
import { bulkOrderActivity } from "../bulkOrderActivity.js";
import { listOrderWhatsAppTemplates } from "../orderWhatsAppTemplates.js";
import { adminOrderStatuses, fulfillmentStages, orderFilterCondition } from "../adminOrderStatuses.js";
import { orderSource, orderFilterKeys, readOrderFilter } from "../../../shared/orderSearchFilters.js";
import { invoicePdf, invoiceNumber, loadNoticeOrder, loadNoticeOrders, NOTICE_KIND, pickupPlace, type NoticeType } from "../notices.js";
import { type StoredAttachment } from "../mail.js";
import { getOrderEmailTemplate, listOrderEmailTemplates, pickupConfirmationTemplate, renderOrderEmail, usesPickupBookingLink, type PickupEmailDetails } from "../orderEmailTemplates.js";
import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma, parseJson } from "../db.js";
import { previewEmail, sendOrderConfirmation, sendOrderEmail } from "../orderEmails.js";
import { releaseForOrder } from "../giftCards.js";
import { actor, assertMarketAllowed, orderLimits, orderScopeParam, requirePerm, scopeCodes, scopeLocations } from "../auth.js";
import { createPickupLink, issuePickupLink, pickupBookingUrl } from "./pickupAppointments.js";
import { emitOrder } from "../webhooks.js";
import { audit, auditOrder } from "../audit.js";
import { loadOrderTimeline } from "../orderTimeline.js";
import { stripe } from "../stripe.js";
import { activeLocationsForMarket, adjustStock, adjustLocationStock, canSell, shouldDecrement, takeStock, allocateSale, marketOfLocation } from "../stock.js";
import { priceTotals, taxRateFor, taxBreakdownFor } from "../money.js";

export const ordersRouter = Router();
ordersRouter.param("id", orderScopeParam);

const include = { items: true, customer: true, market: { include: { regions: true } }, refunds: { orderBy: { createdAt: "desc" } } } as const;
const shape = (o: any) => ({
  ...o,
  ...adminOrderStatuses(o),
  displayStatus: o.status === "open" && o.pickupReadyAt ? "ready_for_pickup" : o.status,
  tags: parseJson<string[]>(o.tags, []),
  shippingAddress: parseJson(o.shippingAddress, {}),
  taxBreakdown: parseJson<{ name: string; amount: number }[]>(o.taxBreakdown ?? "[]", []),
  market: o.market && { ...o.market, countries: parseJson(o.market.countries, []) },
});

async function draftCreators(orders: { channel: string; createdById: string | null }[]) {
  const ids = [...new Set(orders.flatMap(o => o.channel === "online" && o.createdById ? [o.createdById] : []))];
  const staff = ids.length ? await prisma.adminUser.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  return new Map(staff.map(person => [person.id, person.name]));
}

// Same filters for the list and the CSV export: status, payment, channel, market, location, and a date range.
function orderWhere(req: Parameters<typeof scopeCodes>[0]): Prisma.OrderWhereInput {
  const { status, paymentStatus, q, marketId, market, location, from, to } = req.query as Record<string, string | undefined>;
  const scope = scopeCodes(req); // staff limited to some markets only ever see those
  const day = (v?: string, end = false) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T${end ? "23:59:59.999" : "00:00:00"}`) : undefined);
  const gte = day(from), lte = day(to, true);
  const pickupReady = status === "ready_for_pickup";
  const search = typeof q === "string" ? q.trim().slice(0, 120) : "";
  const number = /^#?\d{1,10}$/.test(search) ? Number(search.replace(/^#/, "")) : null;
  const matches: Prisma.OrderWhereInput[] = [];
  for (const key of orderFilterKeys) {
    const filter = readOrderFilter(key, req.query);
    if (filter) matches.push(orderFilterCondition(key, filter));
  }
  const orderStates = readOrderFilter("orderState", req.query);
  const includeDrafts = orderStates?.operator === "is" && orderStates.values.includes("draft");
  if (search) matches.push({ OR: [
    ...(number !== null && number <= 2147483647 ? [{ number }] : []),
    { shippingName: { contains: search } },
    { trackingNumber: { contains: search } },
    { tags: { contains: search } },
    { customer: { OR: [{ name: { contains: search } }, { email: { contains: search } }, { phone: { contains: search } }] } },
  ] });
  return {
    // drafts live under /drafts or ?status=draft; they are not orders yet
    status: pickupReady ? "open" : status || (includeDrafts ? undefined : { not: "draft" }),
    ...(pickupReady && { pickupReadyAt: { not: null } }),
    ...(paymentStatus && { paymentStatus }),
    ...(location && { locationId: location }),
    AND: [...orderLimits(req), ...matches], // assigned locations, and for Sellers only their own orders
    ...(marketId && { marketId }),
    ...(market ? { market: { code: scope && !scope.includes(market.toUpperCase()) ? "-" : market.toUpperCase() } } : scope ? { market: { code: { in: scope } } } : {}),
    ...((gte || lte) && { createdAt: { ...(gte && { gte }), ...(lte && { lte }) } }),
  };
}

const orderSortQuery = z.object({
  sort: z.enum(["date", "number", "payment", "fulfillment", "status", "total"]).default("date"),
  dir: z.enum(["asc", "desc"]).default("desc"),
});

function listOrder(query: Parameters<typeof orderWhere>[0]["query"]): Prisma.OrderOrderByWithRelationInput[] {
  const { sort, dir } = orderSortQuery.parse(query);
  const fields = { date: "createdAt", number: "number", payment: "paymentStatus", fulfillment: "status", status: "status", total: "total" } as const;
  // Keep totals in the same currency together so the numbers are comparable.
  const order: Prisma.OrderOrderByWithRelationInput[] = sort === "total" ? [{ currency: "asc" }] : [];
  if (sort === "status") order.push({ archivedAt: { sort: dir, nulls: dir === "asc" ? "first" : "last" } });
  order.push({ [fields[sort]]: dir });
  if (sort === "fulfillment") order.push({ fulfillmentStage: dir }, { pickupReadyAt: dir });
  if (sort === "payment") order.push({ paymentExpiredAt: dir }, { refundedAmount: dir }, { manualPaidAmount: dir }, { paymentDueAt: dir });
  order.push({ id: dir });
  return order;
}

ordersRouter.get("/", async (req, res) => {
  const orders = await prisma.order.findMany({ where: orderWhere(req), include, orderBy: listOrder(req.query), take: 200 });
  res.setHeader("Cache-Control", "no-store");
  const creators = await draftCreators(orders);
  res.json(orders.map(o => ({ ...shape(o), creatorName: creators.get(o.createdById ?? "") })));
});

// Locations the signed-in staff member can filter by.
ordersRouter.get("/locations", async (req, res) => {
  const scope = scopeLocations(req);
  const { marketId } = z.object({ marketId: z.string().min(1).optional() }).parse(req.query);
  if (marketId) {
    await assertMarketAllowed(req, marketId);
    return void res.json(await activeLocationsForMarket(prisma, marketId, scope));
  }
  const rows = await prisma.location.findMany({
    where: { active: true, ...(scope ? { id: { in: scope } } : {}) },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    select: { id: true, name: true, marketId: true, country: true },
  });
  res.json(await Promise.all(rows.map(async (location) => ({
    id: location.id, name: location.name, marketId: await marketOfLocation(prisma, location),
  }))));
});

// CSV of the orders the filters match (one row per order). Amounts are in the order's own currency, never mixed.
ordersRouter.get("/export.csv", async (req, res) => {
  requirePerm(req, "orders.export");
  const orders = await prisma.order.findMany({ where: orderWhere(req), include, orderBy: listOrder(req.query), take: 5000 });
  const creators = await draftCreators(orders);
  const head = ["Order", "Date", "Customer", "Email", "Market", "Currency", "Order source", "Location", "Items", "Subtotal", "Discount", "Shipping", "Tax", "Total", "Refunded", "Payment", "Status", "Tags", "Payment status", "Order status", "Fulfilment status"];
  const m = (n: number) => (n / 100).toFixed(2);
  const lines = orders.map((o) => {
    const statuses = adminOrderStatuses(o);
    return [
      o.number, o.createdAt.toISOString(), o.customer?.name ?? "", o.customer?.email ?? "", o.market.code,
      o.currency, orderSource({ ...o, creatorName: creators.get(o.createdById ?? "") }), o.locationName ?? "",
      o.items.reduce((n, i) => n + i.quantity, 0), m(o.subtotal), m(o.discount), m(o.shipping), m(o.tax), m(o.total),
      m(o.refundedAmount), o.paymentStatus, o.status, parseJson<string[]>(o.tags, []).join(", "),
      statuses.displayPaymentStatus, statuses.orderStatus, statuses.fulfillmentStatus,
    ].map(csvCell).join(",");
  });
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
  const { range, market, location, from, to } = req.query as Record<string, string | undefined>;
  const channel = readOrderFilter("channel", req.query);
  const scope = scopeCodes(req);
  const now = new Date();
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  if (range === "7d") start.setDate(start.getDate() - 6);
  else if (range === "30d") start.setDate(start.getDate() - 29);
  else if (range === "90d") start.setDate(start.getDate() - 89);
  else if (range === "year") { start.setMonth(0, 1); }
  const dates = dayRange(from, to) ?? (range === "all" ? undefined : { gte: start });
  const orders = await prisma.order.findMany({
    where: {
      status: { notIn: ["draft"] }, ...(dates && { createdAt: dates }),
      ...(location && { locationId: location }),
      AND: [...orderLimits(req), ...(channel ? [orderFilterCondition("channel", channel)] : [])],
      ...(market ? { market: { code: scope && !scope.includes(market.toUpperCase()) ? "-" : market.toUpperCase() } } : scope ? { market: { code: { in: scope } } } : {}),
    },
    select: { status: true, archivedAt: true, paymentStatus: true, currency: true, total: true, refundedAmount: true, items: { select: { quantity: true } } },
  });
  const money = new Map<string, { sales: number; refunds: number }>();
  let items = 0, fulfilled = 0, toFulfil = 0;
  for (const o of orders) {
    items += o.items.reduce((a, i) => a + i.quantity, 0);
    if (o.status === "fulfilled") fulfilled++;
    if (o.status === "open" && !o.archivedAt && o.paymentStatus === "paid" && o.refundedAmount === 0) toFulfil++;
    if (o.paymentStatus === "paid" || o.paymentStatus === "refunded" || o.paymentStatus === "partially_refunded") {
      const m = money.get(o.currency) ?? { sales: 0, refunds: 0 };
      m.sales += o.total; m.refunds += o.refundedAmount ?? 0; money.set(o.currency, m);
    }
  }
  res.json({ orders: orders.length, items, fulfilled, toFulfil, money: [...money].map(([currency, v]) => ({ currency, ...v })) });
});

const templateId = z.string().min(1).max(100).regex(/^[a-z0-9_]+$/);
const canonicalKind = (id: string) => Object.hasOwn(NOTICE_KIND, id) ? NOTICE_KIND[id as NoticeType] : id;

ordersRouter.get("/whatsapp-templates", async (req, res) => {
  requirePerm(req, "orders.manage");
  res.setHeader("Cache-Control", "no-store");
  res.json((await listOrderWhatsAppTemplates()).filter(t => t.id !== "announcement" && t.id !== "restock"));
});

ordersRouter.get("/notification-types", async (req, res) => {
  requirePerm(req, "orders.manage");
  res.json((await listOrderEmailTemplates()).filter(({ id }) => id !== "announcement" && id !== "restock" && id !== pickupConfirmationTemplate)
    .map(({ id, name }) => ({ id, name })));
});

ordersRouter.get("/notices", async (req, res) => {
  const ids = String(req.query.ids ?? "").split(",").filter(Boolean).slice(0, 200);
  const orders = await prisma.order.findMany({ where: { ...orderWhere(req), id: { in: ids } }, select: { id: true } });
  const rows = await prisma.emailLog.groupBy({
    by: ["orderId", "kind"],
    where: { orderId: { in: orders.map(({ id }) => id) }, status: "sent" },
    _max: { createdAt: true, sentAt: true },
  });
  const out: Record<string, Record<string, string>> = {};
  for (const row of rows) {
    const sent = (out[row.orderId!] ??= {});
    const time = (row._max.sentAt ?? row._max.createdAt)!.toISOString();
    sent[row.kind] = time;
    for (const [alias, kind] of Object.entries(NOTICE_KIND)) if (kind === row.kind) sent[alias] = time;
  }
  res.json(out);
});

function updatePickupReadiness(id: string, ready: boolean) {
  return prisma.order.updateMany({
    where: { id, status: "open", archivedAt: null, items: { some: { physical: true } }, pickupReadyAt: ready ? null : { not: null } },
    data: { pickupReadyAt: ready ? new Date() : null },
  });
}

ordersRouter.post("/notify", async (req, res) => {
  // A manual send is intentional. Clients can still opt into first-send-only behavior.
  const d = z.object({ ids: z.array(z.string().min(1).max(100)).min(1).max(200), type: templateId, force: z.boolean().default(true) }).parse(req.body);
  const template = await getOrderEmailTemplate(canonicalKind(d.type));
  if (!template || template.id === "announcement" || template.id === "restock" || template.id === pickupConfirmationTemplate) return void res.status(404).json({ error: "Template not found" });
  const bookingEmail = usesPickupBookingLink(template);
  const ids = [...new Set(d.ids)];
  const orders = await loadNoticeOrders({ ...orderWhere(req), id: { in: ids }, status: { not: "draft" } });
  const byId = new Map(orders.map((order) => [order.id, order]));
  const send = async (id: string) => {
    const order = byId.get(id);
    if (!order) return { id, number: null, status: "not_allowed" };
    if (template.id === "partial_payment_confirmation" && !partialPayment(order)) {
      return { id, number: order.number, status: "skipped", error: "This order is not partially paid." };
    }
    if (template.id === "payment_link" && order.customer?.email && !order.paymentLinkUrl) {
      return { id, number: order.number, status: "no_link" };
    }
    const pickupNotice = template.id === "pickup_ready";
    if (pickupNotice && (order.status !== "open" || order.archivedAt || !order.items.some((item) => item.physical))) {
      return { id, number: order.number, status: "pickup_unavailable" };
    }
    let pickup: PickupEmailDetails | undefined;
    if (bookingEmail && order.customer?.email) {
      try {
        const invitation = await issuePickupLink(req, id);
        pickup = { bookingLink: pickupBookingUrl(invitation.path), address: invitation.address };
      } catch (error) {
        return { id, number: order.number, status: "pickup_link_unavailable", error: (error as Error).message };
      }
    }
    const result = await sendOrderEmail(order, template, d.force, pickup);
    if (pickupNotice && result.status === "sent") {
      try {
        const updated = await updatePickupReadiness(id, true);
        if (updated.count) await auditOrder(req, order, "order_pickup_ready");
      } catch (error) {
        console.error("pickup status update failed:", (error as Error).message);
        return { id, number: order.number, status: "sent", error: "The email was sent, but pickup readiness could not be saved." };
      }
    }
    return { id, number: order.number, ...result };
  };
  const results: Awaited<ReturnType<typeof send>>[] = [];
  // Bound SMTP concurrency while keeping results in selection order.
  for (let start = 0; start < ids.length; start += 5) {
    results.push(...await Promise.all(ids.slice(start, start + 5).map(send)));
  }
  await audit(req, "order_notices_sent", `${template.name} to ${results.filter((r) => r.status === "sent").length} of ${ids.length} orders`);
  res.json({ results });
});

ordersRouter.get("/:id", async (req, res) => {
  const o = await prisma.order.findUnique({ where: { id: req.params.id }, include });
  if (!o) return void res.status(404).json({ error: "not found" });
  const creators = await draftCreators([o]);
  res.json({ ...shape(o), creatorName: creators.get(o.createdById ?? "") });
});

ordersRouter.get("/:id/timeline", async (req, res) => {
  const cursor = z.string().max(350).optional().parse(req.query.cursor);
  const page = await loadOrderTimeline(req.params.id, cursor);
  if (!page) return void res.status(404).json({ error: "Order not found" });
  res.setHeader("Cache-Control", "no-store");
  res.json(page);
});

ordersRouter.post("/:id/timeline/comments", async (req, res) => {
  const { text } = z.object({ text: z.string().trim().min(1).max(3000) }).parse(req.body);
  const id = req.params.id;
  const order = await prisma.order.findUnique({ where: { id }, select: { id: true } });
  if (!order) return void res.status(404).json({ error: "Order not found" });
  const user = actor(req);
  const author = (user.name?.trim() || user.email || "Staff").slice(0, 191);
  const comment = await prisma.orderComment.create({
    data: { orderId: id, author, text }, select: { id: true, createdAt: true },
  });
  res.status(201).json(comment);
});

ordersRouter.get("/:id/notice-preview", async (req, res) => {
  const kind = canonicalKind(templateId.parse(req.query.type));
  const [order, template] = await Promise.all([loadNoticeOrder(req.params.id), getOrderEmailTemplate(kind)]);
  if (!order || !template || template.id === "announcement" || template.id === "restock") return void res.status(404).json({ error: "Order or template not found" });
  if (kind === "partial_payment_confirmation" && !partialPayment(order)) {
    return void res.status(409).json({ error: "This order is not partially paid." });
  }
  const { subject, html, attachment } = await renderOrderEmail(order, template, true);
  res.json({ to: order.customer?.email ?? null, subject, html, attachment, missingLink: kind === "payment_link" && !order.paymentLinkUrl });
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
  const cursor = z.string().max(100).optional().parse(req.query.cursor);
  const orderId = req.params.id;
  if (cursor && !(await prisma.emailLog.findFirst({ where: { id: cursor, orderId }, select: { id: true } }))) {
    return void res.status(404).json({ error: "Email history entry not found" });
  }
  const rows = await prisma.emailLog.findMany({
    where: { orderId },
    select: { id: true, kind: true, templateName: true, toEmail: true, subject: true, status: true, error: true, createdAt: true, sentAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 51,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
  });
  res.json({ rows: rows.slice(0, 50), next: rows.length > 50 ? rows[49].id : null });
});

ordersRouter.get("/:id/emails/:emailId", async (req, res) => {
  const entry = await prisma.emailLog.findFirst({ where: { id: req.params.emailId, orderId: req.params.id } });
  if (!entry) return void res.status(404).json({ error: "Email history entry not found" });
  const { attachments, sendKey, ...email } = entry;
  res.setHeader("Cache-Control", "no-store");
  const files = (attachments ?? []) as StoredAttachment[];
  const previewHtml = files.reduce((html, file) => html && file.cid && file.contentType === "image/png"
    ? html.replaceAll(`src="cid:${file.cid}"`, `src="data:image/png;base64,${file.content}"`)
    : html, email.htmlBody);
  res.json({
    ...email,
    ...(previewHtml !== email.htmlBody && { previewHtml }),
    attachments: files.flatMap(({ filename, cid }, index) => cid ? [] : [{ filename, index }]),
  });
});

ordersRouter.get("/:id/emails/:emailId/attachments/:index", async (req, res) => {
  const index = z.coerce.number().int().min(0).parse(req.params.index);
  const entry = await prisma.emailLog.findFirst({ where: { id: req.params.emailId, orderId: req.params.id }, select: { attachments: true } });
  const file = ((entry?.attachments ?? []) as StoredAttachment[])[index];
  if (!file) return void res.status(404).json({ error: "Attachment not found" });
  res.setHeader("Cache-Control", "no-store");
  res.attachment(file.filename).send(Buffer.from(file.content, "base64"));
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

ordersRouter.post("/:id/activity", bulkOrderActivity);

ordersRouter.patch("/:id/archive", async (req, res) => {
  const { archived } = z.object({ archived: z.boolean() }).parse(req.body);
  const id = req.params.id;
  const changed = await prisma.order.updateMany({
    where: { id, status: { not: "draft" }, archivedAt: archived ? null : { not: null } },
    data: { archivedAt: archived ? new Date() : null },
  });
  const order = await prisma.order.findUnique({ where: { id }, include });
  if (!order) return void res.status(404).json({ error: "Order not found" });
  if (order.status === "draft") return void res.status(409).json({ error: "Only placed orders can be archived" });
  if (changed.count) await auditOrder(req, order, archived ? "order_archived" : "order_unarchived");
  res.json(shape(order));
});

const fulfillmentInput = z.object({
  stage: z.enum(fulfillmentStages),
  scheduledAt: z.iso.datetime().optional(),
  items: z.array(z.object({ id: z.string(), quantity: z.number().int().min(0) })).max(500).optional(),
});

ordersRouter.patch("/:id/fulfillment", async (req, res) => {
  const d = fulfillmentInput.parse(req.body);
  const scheduledAt = d.scheduledAt ? new Date(d.scheduledAt) : null;
  if (d.stage === "scheduled" && (!scheduledAt || scheduledAt <= new Date())) throw bad("Choose a future fulfilment time");
  const order = await prisma.$transaction(async (tx) => {
    const id = req.params.id;
    const current = await tx.order.findUnique({ where: { id }, include: { items: true } });
    if (!current) throw bad("Order not found", 404);
    if (current.status !== "open" || current.archivedAt) throw bad("Only active open orders can change fulfilment", 409);
    if (d.stage === "partially_fulfilled") {
      if (current.paymentStatus !== "paid") throw bad("Collect payment before recording a partial fulfilment", 409);
      const quantities = new Map(d.items?.map(({ id, quantity }) => [id, quantity]));
      if (quantities.size !== current.items.length || d.items?.length !== current.items.length) throw bad("Enter a fulfilled quantity for each order item");
      const selections = current.items.map((item) => {
        const quantity = quantities.get(item.id);
        if (quantity === undefined || quantity > item.quantity) throw bad(`Invalid fulfilled quantity for ${item.title}`);
        return { id: item.id, quantity, ordered: item.quantity };
      });
      if (!selections.some(({ quantity }) => quantity > 0) || selections.every(({ quantity, ordered }) => quantity === ordered)) {
        throw bad("Record some items for partial fulfilment. Use Mark as fulfilled when all items are complete.");
      }
      for (const { id, quantity } of selections) await tx.orderItem.update({ where: { id }, data: { fulfilledQuantity: quantity } });
    }
    if (d.stage === "unfulfilled") await tx.orderItem.updateMany({ where: { orderId: id }, data: { fulfilledQuantity: 0 } });
    return tx.order.update({
      where: { id },
      data: { fulfillmentStage: d.stage === "unfulfilled" ? null : d.stage, fulfillmentScheduledAt: d.stage === "scheduled" ? scheduledAt : null, pickupReadyAt: null },
      include,
    });
  }, { isolationLevel: "Serializable" });
  const completion = d.stage === "partially_fulfilled" ? `, ${order.items.reduce((sum, item) => sum + item.fulfilledQuantity, 0)} units fulfilled` : "";
  await auditOrder(req, order, "order_fulfillment_updated", d.stage + completion);
  res.json(shape(order));
});

ordersRouter.patch("/:id/payment-due", async (req, res) => {
  const { dueAt } = z.object({ dueAt: z.iso.datetime().nullable() }).parse(req.body);
  const id = req.params.id;
  const changed = await prisma.order.updateMany({
    where: { id, status: "open", archivedAt: null, paymentStatus: "pending" },
    data: { paymentDueAt: dueAt ? new Date(dueAt) : null },
  });
  if (!changed.count) throw bad("Only active orders awaiting payment can set a due date", 409);
  const order = await prisma.order.findUniqueOrThrow({ where: { id }, include });
  await auditOrder(req, order, "order_payment_due_updated", dueAt ? "Due date set" : "Due date cleared");
  res.json(shape(order));
});

ordersRouter.post("/:id/manual-payment", async (req, res) => {
  const { amount, method, recordedAmount } = z.object({
    amount: z.number().int().positive(),
    method: z.enum(["cash", "bank_transfer", "other"]),
    recordedAmount: z.number().int().min(0),
  }).parse(req.body);
  const id = req.params.id;
  const current = await prisma.order.findUnique({ where: { id } });
  if (!current) throw bad("Order not found", 404);
  if (current.manualPaidAmount !== recordedAmount) throw bad("The recorded balance changed. Refresh the order before recording another payment.", 409);
  if (current.status !== "open" || current.archivedAt || current.paymentStatus !== "pending" || current.stripeSessionId || current.stripePaymentIntentId || current.paymentMethod === "stripe" || current.giftCardAmount) {
    throw bad("Manual instalments are available on active unpaid orders without an online payment session or gift card", 409);
  }
  const totalPaid = recordedAmount + amount;
  if (totalPaid > current.total) throw bad("The payment exceeds the outstanding balance");
  const paid = totalPaid === current.total;
  const changed = await prisma.order.updateMany({
    where: { id, status: "open", archivedAt: null, paymentStatus: "pending", manualPaidAmount: recordedAmount, total: current.total,
      stripeSessionId: null, stripePaymentIntentId: null, giftCardAmount: 0, OR: [{ paymentMethod: null }, { paymentMethod: { not: "stripe" } }] },
    data: { manualPaidAmount: totalPaid, paymentMethod: method, paymentExpiredAt: null, ...(paid && { paymentStatus: "paid", paymentDueAt: null }) },
  });
  if (!changed.count) throw bad("The order changed. Refresh it before recording the payment.", 409);
  await auditOrder(req, current, "order_manual_payment_recorded", `${(amount / 100).toFixed(2)} ${current.currency}, ${method}`);
  const order = await prisma.order.findUniqueOrThrow({ where: { id }, include });
  res.json(shape(order));
});

ordersRouter.patch("/:id/location", async (req, res) => {
  const storeLocationId = z.string().min(1).max(100);
  const { locationId, previousLocationId } = z.object({ locationId: storeLocationId, previousLocationId: storeLocationId.nullable().optional() }).parse(req.body);
  const { id } = req.params;
  const order = await prisma.order.findUnique({
    where: { id }, select: { id: true, number: true, marketId: true, locationId: true, locationName: true },
  });
  if (!order) throw bad("Order not found", 404);
  if (previousLocationId !== undefined && previousLocationId !== order.locationId) {
    throw bad("The store location changed. Refresh the order and try again.", 409);
  }
  const locations = await activeLocationsForMarket(prisma, order.marketId, scopeLocations(req));
  const location = locations.find((candidate) => candidate.id === locationId);
  if (!location) throw bad("Choose an available store location for this market");
  const updated = await prisma.order.updateMany({
    where: { id, marketId: order.marketId, locationId: order.locationId, status: "open", archivedAt: null, items: { some: { physical: true } } },
    data: {
      locationId: location.id,
      locationName: location.name,
      ...(order.locationId && order.locationId !== location.id && { pickupReadyAt: null }),
    },
  });
  if (!updated.count) throw bad("Only open pickup orders can change store location. Refresh the order and try again.", 409);
  if (order.locationId !== location.id) {
    await auditOrder(req, order, order.locationId ? "order_location_changed" : "order_location_assigned",
      order.locationName ? `${order.locationName} to ${location.name}` : location.name);
  }
  res.json({ locationId: location.id, locationName: location.name });
});

ordersRouter.post("/:id/pickup-link", createPickupLink);

ordersRouter.patch("/:id/pickup", async (req, res) => {
  requirePerm(req, "orders.manage");
  const { ready } = z.object({ ready: z.boolean() }).parse(req.body);
  const id = req.params.id;
  const changed = await updatePickupReadiness(id, ready);
  const order = await prisma.order.findUnique({
    where: { id }, select: { id: true, number: true, status: true, archivedAt: true, pickupReadyAt: true, items: { where: { physical: true }, take: 1, select: { id: true } } },
  });
  if (!order) return void res.status(404).json({ error: "Order not found" });
  if (order.status !== "open" || order.archivedAt || !order.items.length) return void res.status(409).json({ error: "Pickup readiness is available for open orders with physical items" });
  if (changed.count) await auditOrder(req, order, ready ? "order_pickup_ready" : "order_pickup_readiness_cleared");
  res.json({ pickupReadyAt: order.pickupReadyAt });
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
  if (d.status && current.archivedAt) return void res.status(409).json({ error: "Unarchive the order before changing its status" });
  if (d.status === "fulfilled" && current.paymentStatus !== "paid") return void res.status(409).json({ error: "only paid orders can be fulfilled" });
  if (d.status === "cancelled" && current.status !== "cancelled") requirePerm(req, "orders.cancel"); // before anything changes

  const o = await prisma.$transaction(async (tx) => {
    if (d.status === "open" && current.status === "fulfilled") {
      await tx.orderItem.updateMany({ where: { orderId: current.id }, data: { fulfilledQuantity: 0 } });
    }
    return tx.order.update({
      where: { id: req.params.id },
      data: {
        ...d,
        tags: d.tags && JSON.stringify(d.tags),
        ...(d.status === "fulfilled" && !current.shippedAt ? { shippedAt: new Date() } : {}),
        ...(d.status === "open" ? { shippedAt: null } : {}),
        ...(d.status && (d.status !== "open" || current.status !== "open")
          ? { pickupReadyAt: null, fulfillmentStage: null, fulfillmentScheduledAt: null }
          : {}),
      },
      include,
    });
  });
  if (d.status === "cancelled" && current.status !== "cancelled") {
    await releaseForOrder(o.id); // gift card money goes back on the card
    void emitOrder("order.cancelled", o.id);
    await auditOrder(req, o, "order_cancelled");
  }
  if (d.status === "fulfilled" && current.status !== "fulfilled") {
    const units = o.items.reduce((sum, item) => sum + item.quantity, 0);
    await auditOrder(req, o, "order_fulfilled", `${units} ${units === 1 ? "unit" : "units"}${o.locationName ? ` at ${o.locationName}` : ""}`);
    void emitOrder("order.fulfilled", o.id);
  }
  if (d.status === "open" && current.status !== "open") await auditOrder(req, o, "order_reopened");
  if (d.notes !== undefined && o.notes !== current.notes) await auditOrder(req, o, "order_note_updated");
  if (d.tags && o.tags !== current.tags) await auditOrder(req, o, "order_tags_updated");
  if (o.carrier !== current.carrier || o.trackingNumber !== current.trackingNumber || o.trackingUrl !== current.trackingUrl || o.packageWeightG !== current.packageWeightG) {
    await auditOrder(req, o, "order_tracking_updated");
  }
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
  return tx.order.update({ where: { id: orderId }, data: { subtotal, discount: t.discount, tax: t.tax, total: t.total, taxBreakdown: taxBreakdownFor(o.market, region, t.tax), pickupReadyAt: null }, include });
}
function assertEditable(o: { status: string; paymentStatus: string; manualPaidAmount: number; archivedAt: Date | null }) {
  if (o.status !== "open" || o.archivedAt) throw bad("Only active open orders can be edited", 409);
  if (o.paymentStatus !== "pending" || o.manualPaidAmount > 0) throw bad("Items can be edited before payments are recorded.", 409);
}

ordersRouter.post("/:id/items", async (req, res) => {
  requirePerm(req, "orders.manage");
  const d = z.object({ variantId: z.string(), quantity: z.number().int().min(1).max(999) }).parse(req.body);
  const cur = await prisma.order.findUnique({ where: { id: req.params.id } });
  if (!cur) return void res.status(404).json({ error: "not found" });
  assertEditable(cur);
  const order = await prisma.$transaction(async (tx) => {
    assertEditable(await tx.order.findUniqueOrThrow({ where: { id: cur.id } }));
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
  }, { isolationLevel: "Serializable" });
  await auditOrder(req, order, "order_item_added");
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
    assertEditable(await tx.order.findUniqueOrThrow({ where: { id: cur.id } }));
    if (item.variantId) {
      const v = await tx.variant.findUnique({ where: { id: item.variantId }, include: { product: { select: { trackInventory: true, continueSelling: true } } } });
      if (v && shouldDecrement(v.product)) { if (cur.locationId) await adjustLocationStock(tx, item.variantId, cur.locationId, item.quantity); else await adjustStock(tx, item.variantId, cur.marketId, item.quantity); } // back on the shelf
    }
    await tx.orderItem.delete({ where: { id: item.id } });
    return reprice(tx, cur.id);
  }, { isolationLevel: "Serializable" });
  await auditOrder(req, order, "order_item_removed", item.title);
  res.json(shape(order));
});

// Payment arrived later (order was created with payment pending): record it. Stock was already taken when the order was created.
ordersRouter.post("/:id/mark-paid", async (req, res) => {
  requirePerm(req, "orders.manage");
  const { method, notify } = z.object({ method: z.enum(["cash", "bank_transfer", "other"]), notify: z.boolean().default(false) }).parse(req.body);
  const cur = await prisma.order.findUnique({ where: { id: req.params.id } });
  if (!cur) return void res.status(404).json({ error: "not found" });
  if (cur.status !== "open" || cur.archivedAt || cur.paymentStatus !== "pending") return void res.status(409).json({ error: "Only active open orders waiting for payment can be marked as paid" });
  const changed = await prisma.order.updateMany({
    where: { id: cur.id, status: "open", archivedAt: null, paymentStatus: "pending", manualPaidAmount: cur.manualPaidAmount, total: cur.total },
    data: { paymentStatus: "paid", paymentMethod: method, paymentDueAt: null, ...(cur.manualPaidAmount > 0 && { manualPaidAmount: cur.total }) },
  });
  if (!changed.count) return void res.status(409).json({ error: "The order changed. Refresh it before recording payment." });
  const o = await prisma.order.findUniqueOrThrow({ where: { id: cur.id }, include });
  if (cur.stripeSessionId) await stripe().checkout.sessions.expire(cur.stripeSessionId).catch(() => {});
  await auditOrder(req, o, "order_marked_paid", `${((o.total - cur.manualPaidAmount) / 100).toFixed(2)} ${o.currency}, ${method}`);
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
  await audit(req, "order_refunded", `order #${o.number} ${(d.amount / 100).toFixed(2)} ${o.currency}${viaStripe ? " via Stripe" : " manually"}`, undefined, o.id);
  if (full) void emitOrder("order.refunded", o.id);
  const fresh = await prisma.order.findUnique({ where: { id: o.id }, include });
  res.json(shape(fresh));
});
