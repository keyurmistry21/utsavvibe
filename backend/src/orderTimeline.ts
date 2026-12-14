import { z } from "zod";
import { prisma } from "./db.js";
import type { OrderTimelineEntry, OrderTimelinePage } from "../../shared/orderTimeline.js";

const pageSize = 30;
const cursorSchema = z.object({
  id: z.string().max(100), at: z.iso.datetime(), source: z.enum(["order", "audit", "comment", "email", "refund"]),
});
type Cursor = z.infer<typeof cursorSchema>;

const actionTitles: Record<string, string> = {
  order_archived: "Order archived",
  order_unarchived: "Order unarchived",
  order_cancelled: "Order cancelled",
  order_reopened: "Order reopened",
  order_fulfilled: "Order marked as fulfilled",
  order_fulfillment_cancelled: "Fulfilment cancelled",
  order_delivered: "Order marked as delivered",
  order_fulfillment_requested: "Fulfilment requested",
  order_fulfillment_request_cancelled: "Fulfilment request cancelled",
  order_payment_captured: "Payment captured",
  order_fulfillment_updated: "Fulfilment updated",
  order_location_assigned: "Store location assigned",
  order_location_changed: "Store location changed",
  order_market_changed: "Order market changed",
  order_pickup_ready: "Order marked ready for pickup",
  order_pickup_readiness_cleared: "Pickup readiness cleared",
  order_marked_paid: "Order manually marked as paid",
  order_online_payment_received: "Online payment received",
  order_gift_card_payment_received: "Order paid by gift card",
  order_manual_payment_recorded: "Manual payment recorded",
  order_payment_due_updated: "Payment due date updated",
  order_payment_expired: "Payment link expired",
  order_provider_refund_updated: "Refund total synced from Stripe",
  order_item_added: "Order item added",
  order_item_removed: "Order item removed",
  order_tracking_updated: "Shipping and tracking updated",
  order_note_updated: "Internal note updated",
  order_tags_updated: "Order tags updated",
  order_placed_from_draft: "Draft converted to an order",
  order_payment_link_created: "Payment link created",
  order_shipping_label_bought: "Shipping label purchased",
  order_shipping_label_voided: "Shipping label voided",
  in_store_sale_cash: "In-store cash payment recorded",
  in_store_sale_created: "In-store checkout started",
  in_store_sale_cancelled: "In-store checkout cancelled",
};

const compare = (a: Cursor, b: Cursor) =>
  b.at.localeCompare(a.at) || b.source.localeCompare(a.source) || b.id.localeCompare(a.id);

function before(cursor: Cursor | null, source: Cursor["source"], field: "at" | "createdAt") {
  if (!cursor) return {};
  const at = new Date(cursor.at);
  if (source !== cursor.source) return { [field]: source < cursor.source ? { lte: at } : { lt: at } };
  return { OR: [{ [field]: { lt: at } }, { [field]: at, id: { lt: cursor.id } }] };
}

function decodeCursor(encoded?: string) {
  if (!encoded) return null;
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")));
  } catch {
    throw Object.assign(new Error("Invalid timeline cursor"), { status: 400 });
  }
}

const readable = (value: string) => value.replace(/_/g, " ").replace(/^./, (char) => char.toUpperCase());

export async function loadOrderTimeline(id: string, encoded?: string): Promise<OrderTimelinePage | null> {
  const cursor = decodeCursor(encoded);
  const order = await prisma.order.findUnique({ where: { id }, select: {
    number: true, createdAt: true, status: true, channel: true, createdById: true,
    salespersonName: true, currency: true, archivedAt: true, shippedAt: true, pickupReadyAt: true, paymentExpiredAt: true,
  } });
  if (!order) return null;

  const mark = `#${order.number}`;
  const auditWhere = {
    action: { in: Object.keys(actionTitles) },
    OR: [{ orderId: id }, { orderId: null, OR: [
      { detail: mark }, { detail: { startsWith: `${mark} (` } },
      { detail: `order ${mark}` }, { detail: { startsWith: `order ${mark} (` } },
    ] }],
  };
  const fallbackActions = [
    ...(order.archivedAt ? ["order_archived"] : []),
    ...(order.shippedAt && order.status === "fulfilled" ? ["order_fulfilled"] : []),
    ...(order.pickupReadyAt && order.status === "open" ? ["order_pickup_ready"] : []),
    ...(order.paymentExpiredAt ? ["order_payment_expired"] : []),
  ];
  const createdAtSort = [{ createdAt: "desc" }, { id: "desc" }] as const;
  const [audits, comments, emails, refunds, knownActions, creator] = await Promise.all([
    prisma.auditLog.findMany({
      where: { AND: [auditWhere, before(cursor, "audit", "at")] }, orderBy: [{ at: "desc" }, { id: "desc" }], take: pageSize + 1,
      select: { id: true, at: true, action: true, detail: true, userEmail: true },
    }),
    prisma.orderComment.findMany({
      where: { orderId: id, ...before(cursor, "comment", "createdAt") }, orderBy: [...createdAtSort], take: pageSize + 1,
    }),
    prisma.emailLog.findMany({
      where: { orderId: id, ...before(cursor, "email", "createdAt") }, orderBy: [...createdAtSort], take: pageSize + 1,
      select: { id: true, kind: true, templateName: true, status: true, toEmail: true, subject: true, createdAt: true },
    }),
    prisma.orderRefund.findMany({
      where: { orderId: id, ...before(cursor, "refund", "createdAt") }, orderBy: [...createdAtSort], take: pageSize + 1,
      select: { id: true, amount: true, method: true, reason: true, createdAt: true, createdByEmail: true },
    }),
    fallbackActions.length ? prisma.auditLog.findMany({
      where: { AND: [auditWhere, { action: { in: fallbackActions } }] }, distinct: ["action"], select: { action: true },
    }) : [],
    order.createdById && !order.salespersonName ? prisma.adminUser.findUnique({
      where: { id: order.createdById }, select: { name: true, email: true },
    }) : null,
  ]);

  const rows: OrderTimelineEntry[] = [];
  const known = new Set(knownActions.map(({ action }) => action));
  const addHistorical = (key: string, title: string, date: Date | null) => {
    if (!date || known.has(key)) return;
    const entry: OrderTimelineEntry = { source: "order", id: key, at: date.toISOString(), title };
    if (!cursor || compare(entry, cursor) > 0) rows.push(entry);
  };
  const created: OrderTimelineEntry = {
    source: "order", id: "created", at: order.createdAt.toISOString(),
    title: order.channel === "in_store" ? "In-store order created" : order.createdById || order.status === "draft" ? "Draft order created" : "Order placed",
    actor: order.salespersonName || creator?.name || creator?.email || undefined,
  };
  if (!cursor || compare(created, cursor) > 0) rows.push(created);
  addHistorical("order_archived", "Order archived", order.archivedAt);
  addHistorical("order_fulfilled", "Order marked as fulfilled", order.status === "fulfilled" ? order.shippedAt : null);
  addHistorical("order_pickup_ready", "Order marked ready for pickup", order.status === "open" ? order.pickupReadyAt : null);
  addHistorical("order_payment_expired", "Payment link expired", order.paymentExpiredAt);

  const amount = (minor: number) => new Intl.NumberFormat("en", { style: "currency", currency: order.currency }).format(minor / 100);
  for (const event of audits) {
    const info = event.detail.replace(/^(?:order )?#-?\d+(?: \((.*)\))?$/i, "$1");
    const oldAmount = event.action === "order_manual_payment_recorded" ? /^(\d+) minor units, ([A-Z]{3}), (.*)$/.exec(info) : null;
    const detail = oldAmount ? `${amount(Number(oldAmount[1]))} · ${oldAmount[3]}` : info;
    rows.push({ id: event.id, source: "audit", at: event.at.toISOString(), title: actionTitles[event.action],
      actor: event.userEmail || undefined, detail: detail ? detail.replace(/_/g, " ") : undefined });
  }
  for (const comment of comments) rows.push({
    id: comment.id, source: "comment", at: comment.createdAt.toISOString(), title: "Staff comment", actor: comment.author, detail: comment.text,
  });
  for (const email of emails) rows.push({
    id: email.id, source: "email", at: email.createdAt.toISOString(), title: email.templateName ?? readable(email.kind),
    detail: [email.toEmail, email.subject].filter(Boolean).join(" · "), emailStatus: email.status,
  });
  for (const refund of refunds) rows.push({
    id: refund.id, source: "refund", at: refund.createdAt.toISOString(), title: `Refund recorded for ${amount(refund.amount)}`,
    actor: refund.createdByEmail || undefined, detail: [readable(refund.method), refund.reason].filter(Boolean).join(" · "),
  });

  rows.sort(compare);
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  return { rows: page, next: last && rows.length > pageSize
    ? Buffer.from(JSON.stringify({ id: last.id, source: last.source, at: last.at })).toString("base64url")
    : null };
}
