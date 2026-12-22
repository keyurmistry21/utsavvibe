import type { Order, Prisma } from "@prisma/client";
import type { OrderFilter, OrderFilterKey } from "../../shared/orderSearchFilters.js";

export const fulfillmentStages = ["unfulfilled", "scheduled", "on_hold", "request_declined", "partially_fulfilled", "requested", "in_progress"] as const;

type StatusFields = Pick<Order,
  "status" | "archivedAt" | "pickupReadyAt" | "fulfillmentStage" | "paymentStatus" | "paymentDueAt" |
  "paymentExpiredAt" | "manualPaidAmount" | "refundedAmount" | "stripeSessionId" | "stripePaymentIntentId" | "paymentMethod"
>;

export function adminOrderStatuses(order: StatusFields) {
  const orderStatus = order.archivedAt ? "archived" : order.status === "fulfilled" ? "open" : order.status;
  const fulfillmentStatus = order.status === "fulfilled" ? (order.fulfillmentStage === "delivered" ? "delivered" : "fulfilled")
    : order.status !== "open" ? "unfulfilled"
    : order.pickupReadyAt ? "ready_for_pickup"
    : order.fulfillmentStage ?? "unfulfilled";
  let displayPaymentStatus = order.paymentStatus;
  if (order.paymentStatus === "paid" && order.refundedAmount > 0) displayPaymentStatus = "partially_refunded";
  if (order.paymentStatus === "failed" && order.paymentExpiredAt) displayPaymentStatus = "expired";
  if (order.paymentStatus === "pending") {
    if (order.manualPaidAmount > 0) displayPaymentStatus = "partially_paid";
    else if (order.paymentExpiredAt) displayPaymentStatus = "expired";
    else if (order.paymentDueAt) displayPaymentStatus = "due";
    else if (!order.stripeSessionId && !order.stripePaymentIntentId && order.paymentMethod !== "stripe") displayPaymentStatus = "unpaid";
  }
  return { orderStatus, fulfillmentStatus, displayPaymentStatus };
}

export function orderStatusFilter(status: string): Prisma.OrderWhereInput {
  if (status === "archived") return { archivedAt: { not: null }, status: { not: "draft" } };
  return { archivedAt: null, status: status === "open" ? { in: ["open", "fulfilled"] } : status };
}

export function fulfillmentStatusFilter(status: string): Prisma.OrderWhereInput {
  if (status === "fulfilled") return { status: "fulfilled" };
  if (status === "delivered") return { status: "fulfilled", fulfillmentStage: "delivered" };
  if (status === "incomplete") return { status: "open", archivedAt: null };
  if (status === "ready_for_pickup") return { status: "open", pickupReadyAt: { not: null } };
  if (status === "unfulfilled") return { OR: [
    { status: { in: ["draft", "cancelled"] } },
    { status: "open", pickupReadyAt: null, fulfillmentStage: null },
  ] };
  return { status: "open", pickupReadyAt: null, fulfillmentStage: { equals: status, not: null } };
}

export function paymentStatusFilter(status: string): Prisma.OrderWhereInput {
  const pending = { paymentStatus: "pending" };
  const zeroPaid = { ...pending, manualPaidAmount: 0, paymentExpiredAt: null };
  const noDueDate = { ...zeroPaid, paymentDueAt: null };
  switch (status) {
    case "paid": return { paymentStatus: "paid", refundedAmount: 0 };
    case "partially_refunded": return { OR: [{ paymentStatus: "partially_refunded" }, { paymentStatus: "paid", refundedAmount: { gt: 0 } }] };
    case "failed": return { paymentStatus: "failed", paymentExpiredAt: null };
    case "expired": return { paymentStatus: { in: ["failed", "pending"] }, paymentExpiredAt: { not: null }, manualPaidAmount: 0 };
    case "partially_paid": return { ...pending, manualPaidAmount: { gt: 0 } };
    case "due": return { ...zeroPaid, paymentDueAt: { not: null } };
    case "unpaid": return { ...noDueDate, stripeSessionId: null, stripePaymentIntentId: null, OR: [{ paymentMethod: null }, { paymentMethod: { not: "stripe" } }] };
    case "pending": return { ...noDueDate, OR: [{ stripeSessionId: { not: null } }, { stripePaymentIntentId: { not: null } }, { paymentMethod: { equals: "stripe", not: null } }] };
    case "outstanding": return { ...pending, status: "open", archivedAt: null };
    default: return { paymentStatus: status };
  }
}

const orderFilterConditions: Record<OrderFilterKey, (value: string) => Prisma.OrderWhereInput> = {
  orderState: orderStatusFilter,
  payment: paymentStatusFilter,
  fulfillment: fulfillmentStatusFilter,
  label: (value) => ({ labelUrl: value === "purchased" ? { not: null } : null }),
  channel: (value) => {
    if (value === "in_store") return { channel: "in_store" };
    if (value === "admin_draft") return { channel: "online", OR: [{ createdById: { not: null } }, { status: "draft" }] };
    return { channel: "online", createdById: null, status: { not: "draft" } };
  },
};

export function orderFilterCondition(key: OrderFilterKey, filter: OrderFilter): Prisma.OrderWhereInput {
  const conditions = filter.values.map(orderFilterConditions[key]);
  const included = conditions.length === 1 ? conditions[0] : { OR: conditions };
  return filter.operator === "is_not" ? { NOT: included } : included;
}
