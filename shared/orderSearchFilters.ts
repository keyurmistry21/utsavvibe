export const orderSearchFields = {
  orderState: {
    label: "Order status",
    options: [["open", "Open"], ["archived", "Archived"], ["cancelled", "Cancelled"], ["draft", "Draft"]],
  },
  payment: {
    label: "Payment status",
    options: [
      ["due", "Due"], ["expired", "Expired"], ["paid", "Paid"], ["partially_paid", "Partially paid"],
      ["partially_refunded", "Partially refunded"], ["pending", "Pending"], ["refunded", "Refunded"],
      ["unpaid", "Unpaid"], ["failed", "Failed"], ["outstanding", "All outstanding"],
    ],
  },
  fulfillment: {
    label: "Fulfilment status",
    options: [
      ["unfulfilled", "Unfulfilled"], ["fulfilled", "Fulfilled"], ["ready_for_pickup", "Ready for pickup"],
      ["requested", "Fulfilment requested"], ["in_progress", "In progress"], ["delivered", "Delivered"],
      ["scheduled", "Scheduled"], ["on_hold", "On hold"], ["request_declined", "Request declined"],
      ["partially_fulfilled", "Partially fulfilled"], ["incomplete", "All incomplete"],
    ],
  },
  label: {
    label: "Label status",
    options: [["purchased", "Purchased"], ["no_label", "No shipping label"]],
  },
  channel: {
    label: "Order source",
    options: [["online", "Website"], ["admin_draft", "Draft order"], ["in_store", "In-store"]],
  },
} as const;

// Converted drafts keep their staff creator even after payment changes the status.
type SourceOrder = { channel?: string; status: string; createdById?: string | null; salespersonName?: string | null; creatorName?: string | null };

export function orderChannel(order: SourceOrder) {
  if (order.channel === "in_store") return { label: "In-store", creator: order.salespersonName };
  if (order.createdById || order.status === "draft") return { label: "Draft order", creator: order.creatorName };
  return { label: "Website", creator: null };
}

export function orderSource(order: SourceOrder, viewerId?: string) {
  const { label, creator } = orderChannel(order);
  const own = viewerId && viewerId === order.createdById;
  if (label === "In-store") return [label, own ? "You" : creator].filter(Boolean).join(" - ");
  const name = own ? "you" : creator;
  return name ? label + " - Created by " + name : label;
}

export type OrderFilterKey = keyof typeof orderSearchFields;
export type OrderFilter = { operator: "is" | "is_not"; values: string[] };
export type OrderFilters = Partial<Record<OrderFilterKey, OrderFilter>>;
export const orderFilterKeys = Object.keys(orderSearchFields) as OrderFilterKey[];

export function readOrderFilter(key: OrderFilterKey, query: Record<string, unknown>): OrderFilter | undefined {
  const raw = query[key];
  if (typeof raw !== "string") return;
  const values = [...new Set(raw.split(",").map((value) => value.trim()))]
    .filter((value) => orderSearchFields[key].options.some(([supported]) => supported === value));
  if (values.length) return { operator: query[`${key}Op`] === "is_not" ? "is_not" : "is", values };
}

export function orderFilterParams(filters: OrderFilters) {
  const params: Record<string, string> = {};
  for (const key of orderFilterKeys) {
    const selection = filters[key];
    if (!selection?.values.length) continue;
    params[key] = selection.values.join(",");
    if (selection.operator === "is_not") params[`${key}Op`] = "is_not";
  }
  return params;
}
