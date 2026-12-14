import type { Request, Response } from "express";
import { z } from "zod";
import { prisma, parseJson } from "./db.js";
import { requirePerm } from "./auth.js";
import { auditOrder } from "./audit.js";
import { releaseForOrder } from "./giftCards.js";
import { stripe } from "./stripe.js";
import { emitOrder } from "./webhooks.js";
import { settlePaidOrder } from "./routes/store.js";

const activity = z.discriminatedUnion("action", [
  z.object({
    action: z.enum(["unfulfilled", "in_progress", "fulfilled", "on_hold", "delivered", "request", "cancel_request", "cancel", "cancel_fulfilment"]),
    expectedStatus: z.enum(["open", "fulfilled"]).optional(),
  }),
  z.object({ action: z.literal("capture"), amount: z.number().int().min(0), currency: z.string().length(3) }),
  z.object({ action: z.enum(["add_tags", "remove_tags"]), tags: z.array(z.string().trim().min(1).max(100)).min(1).max(50) }),
]);
const conflict = (message: string) => Object.assign(new Error(message), { status: 409 });

export async function bulkOrderActivity(req: Request<{ id: string }>, res: Response) {
  requirePerm(req, "orders.manage");
  const input = activity.parse(req.body);
  const order = await prisma.order.findUnique({ where: { id: req.params.id } });
  if (!order || order.status === "draft") throw conflict("Choose a placed order");
  const { id } = order;
  if (input.action === "capture") {
    if (order.archivedAt || order.status !== "open" || order.paymentStatus !== "pending" || order.manualPaidAmount ||
      order.paymentMethod !== "stripe" || (!order.stripePaymentIntentId && !order.stripeSessionId)) {
      throw conflict("This order has no Stripe payment to capture");
    }
    const balance = order.total - order.giftCardAmount;
    if (balance <= 0 || balance !== input.amount || order.currency !== input.currency) {
      throw conflict("The balance changed. Refresh the list and review the payments again.");
    }
    const client = stripe();
    const session = !order.stripePaymentIntentId && order.stripeSessionId
      ? await client.checkout.sessions.retrieve(order.stripeSessionId) : null;
    const intentId = order.stripePaymentIntentId || (typeof session?.payment_intent === "string" ? session.payment_intent : null);
    if (!intentId) throw conflict("This order has no Stripe authorization");
    const intent = await client.paymentIntents.retrieve(intentId);
    if (intent.metadata.orderId !== id || intent.currency !== order.currency.toLowerCase() || intent.amount !== balance) {
      throw conflict("The Stripe payment does not match this order's balance and currency");
    }
    if (intent.status !== "requires_capture" && intent.status !== "succeeded") {
      throw conflict("Stripe has no authorized funds available to capture");
    }
    if (intent.status === "requires_capture" && intent.amount_capturable !== balance) {
      throw conflict("The authorized amount does not match the order balance");
    }
    const paid = intent.status === "succeeded" ? intent : await client.paymentIntents.capture(intent.id,
      { amount_to_capture: balance }, { idempotencyKey: `order-capture-${id}-${intent.id}` });
    if (paid.status !== "succeeded" || paid.amount_received !== balance) throw conflict("Stripe has not confirmed full payment");
    if (await settlePaidOrder(id, paid.id)) await auditOrder(req, order, "order_payment_captured");
    return void res.json({ changed: true });
  }

  if ("tags" in input) {
    const tags = parseJson<string[]>(order.tags, []);
    const selected = new Set(input.tags);
    const next = input.action === "add_tags" ? [...new Set([...tags, ...input.tags])] : tags.filter((tag) => !selected.has(tag));
    const value = JSON.stringify(next);
    if (value === order.tags) return void res.json({ changed: false });
    const updated = await prisma.order.updateMany({ where: { id, tags: order.tags }, data: { tags: value } });
    if (!updated.count) throw conflict("Tags changed. Refresh the order and try again.");
    await auditOrder(req, order, "order_tags_updated");
    return void res.json({ changed: true });
  }

  const { action } = input;
  if (action === "cancel") requirePerm(req, "orders.cancel");
  const cancelFulfilment = action === "cancel_fulfilment";
  const confirmDelivery = action === "delivered" && input.expectedStatus === "fulfilled";
  if (input.expectedStatus && order.status !== input.expectedStatus) {
    throw conflict("The order status changed. Refresh the order and try again.");
  }
  if (cancelFulfilment && order.status !== "fulfilled") throw conflict("This action requires a fulfilled order");
  if ((order.archivedAt && !cancelFulfilment && !confirmDelivery) || (order.status !== "open" && order.status !== "fulfilled")) {
    throw conflict("This action requires an active order");
  }
  if (order.status === "fulfilled" && !["unfulfilled", "fulfilled", "delivered", "cancel_fulfilment"].includes(action)) {
    throw conflict("This action requires an open order");
  }
  if (action === "cancel_request" && order.fulfillmentStage !== "requested") {
    throw conflict("No active fulfilment request");
  }
  if ((action === "fulfilled" || action === "delivered") && order.paymentStatus !== "paid" && order.status !== "fulfilled") {
    throw conflict("Collect payment before fulfilling the order");
  }
  if (action === "fulfilled" && order.status === "fulfilled") return void res.json({ changed: false });

  const status = action === "cancel" ? "cancelled" : action === "fulfilled" || action === "delivered" ? "fulfilled" : "open";
  const fulfillmentStage = action === "request" ? "requested"
    : action === "on_hold" || action === "in_progress" || action === "delivered" ? action : null;
  if (order.status === status && order.fulfillmentStage === fulfillmentStage && !order.pickupReadyAt && !order.fulfillmentScheduledAt) {
    return void res.json({ changed: false });
  }

  await prisma.$transaction(async (tx) => {
    const updated = await tx.order.updateMany({
      where: {
        id, status: order.status, archivedAt: order.archivedAt, paymentStatus: order.paymentStatus,
        fulfillmentStage: order.fulfillmentStage, pickupReadyAt: order.pickupReadyAt, fulfillmentScheduledAt: order.fulfillmentScheduledAt,
      },
      data: { status, fulfillmentStage, fulfillmentScheduledAt: null, pickupReadyAt: null,
        shippedAt: status === "fulfilled" ? order.shippedAt ?? new Date() : status === "open" ? null : order.shippedAt },
    });
    if (!updated.count) throw conflict("Order changed. Refresh the list and try again.");
    if (action === "unfulfilled" || cancelFulfilment) await tx.orderItem.updateMany({ where: { orderId: id }, data: { fulfilledQuantity: 0 } });
  });

  if (action === "cancel") {
    await releaseForOrder(id);
    void emitOrder("order.cancelled", id);
    await auditOrder(req, order, "order_cancelled");
  } else if (cancelFulfilment) {
    await auditOrder(req, order, "order_fulfillment_cancelled");
  } else if (action === "delivered") {
    if (order.status !== "fulfilled") void emitOrder("order.fulfilled", id);
    await auditOrder(req, order, "order_delivered");
  } else if (action === "fulfilled") {
    void emitOrder("order.fulfilled", id);
    await auditOrder(req, order, "order_fulfilled");
  } else {
    const event = action === "request" ? "order_fulfillment_requested" : action === "cancel_request" ? "order_fulfillment_request_cancelled"
      : order.status === "fulfilled" ? "order_reopened" : "order_fulfillment_updated";
    await auditOrder(req, order, event, action === "in_progress" ? "In progress" : action === "on_hold" ? "On hold" : "");
  }
  res.json({ changed: true });
}
