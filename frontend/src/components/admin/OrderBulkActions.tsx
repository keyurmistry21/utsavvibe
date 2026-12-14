"use client";

import { useState } from "react";
import { api, money, type Order } from "@/lib/api";
import { useCan } from "@/lib/perms";
import { Select } from "../Select";
import { Modal } from "./Modal";
import { useApi } from "./hooks";
import { BulkShippingLabels } from "./BulkShippingLabels";

const markActions = [
  ["unfulfilled", "Unfulfilled"], ["in_progress", "In progress"], ["fulfilled", "Fulfilled"],
  ["on_hold", "On hold"], ["delivered", "Delivered"],
] as const;
const moreActions = [
  ["request", "Request fulfilment"], ["cancel_request", "Cancel fulfilment requests"],
  ["location", "Change fulfilment location"], ["archive", "Archive orders"], ["unarchive", "Unarchive orders"],
  ["cancel", "Cancel orders"], ["add_tags", "Add tags"], ["remove_tags", "Remove tags"],
] as const;
type Action = (typeof markActions)[number][0] | (typeof moreActions)[number][0] | "capture";
const titles: Record<Action, string> = {
  ...Object.fromEntries(markActions.map(([key, label]) => [key, `Mark as ${label.toLowerCase()}`])),
  ...Object.fromEntries(moreActions),
  capture: "Capture payments",
} as Record<Action, string>;

type Result = { id: string; number: number; status: "updated" | "skipped" | "failed"; message: string };
type Location = { id: string; name: string; marketId: string | null };

async function apply(order: Order, action: Action, locationId: string, tags: string[]) {
  const path = `/orders/${order.id}`;
  const options = { method: "PATCH", toast: false } as const;
  if (action === "archive" || action === "unarchive") {
    const archived = action === "archive";
    if (!!order.archivedAt === archived) return false;
    await api(`${path}/archive`, { ...options, json: { archived } });
    return true;
  }
  if (action === "location") {
    if (order.locationId === locationId) return false;
    await api(`${path}/location`, { ...options, json: { locationId, previousLocationId: order.locationId ?? null } });
    return true;
  }
  const json = action === "capture"
    ? { action, amount: Math.max(0, order.total - (order.giftCardAmount ?? 0)), currency: order.currency }
    : { action, tags };
  return (await api<{ changed: boolean }>(`${path}/activity`, { method: "POST", toast: false, json })).changed;
}

function LocationForOrders({ orders, value, onChange }: { orders: Order[]; value: string; onChange: (value: string) => void }) {
  const { data, error } = useApi<Location[]>("/orders/locations");
  const markets = new Map(orders.map(({ market }) => [market.id, market.name]));
  const locations = data?.filter(({ marketId }) => marketId && markets.has(marketId)) ?? [];
  return <div className="field">
    <label htmlFor="bulk-location">Store location</label>
    <Select id="bulk-location" value={value} disabled={!locations.length} onChange={(e) => onChange(e.target.value)}>
      <option value="" disabled>{data ? locations.length ? "Choose a store" : "No stores available" : "Loading stores..."}</option>
      {locations.map(({ id, name, marketId }) => <option key={id} value={id}>{name}{markets.size > 1 && marketId ? ` · ${markets.get(marketId)}` : ""}</option>)}
    </Select>
    {error && <div className="error" role="alert">{error}</div>}
  </div>;
}

function ActivityDialog({ action, orders, onClose, onDone }: { action: Action; orders: Order[]; onClose: () => void; onDone: () => void }) {
  const [tagText, setTagText] = useState("");
  const [locationId, setLocationId] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  const tags = [...new Set(tagText.split(",").map((tag) => tag.trim()).filter(Boolean))];
  const tagAction = action === "add_tags" || action === "remove_tags";
  const valid = (!tagAction || (tags.length > 0 && tags.length <= 50 && tags.every((tag) => tag.length <= 100))) &&
    (action !== "location" || !!locationId);
  const captureTotals = new Map<string, number>();
  if (action === "capture") for (const o of orders) {
    if (o.status !== "open" || o.archivedAt || o.paymentStatus !== "pending" || o.paymentMethod !== "stripe" || o.manualPaidAmount ||
      (!o.stripePaymentIntentId && !o.stripeSessionId)) continue;
    captureTotals.set(o.currency, (captureTotals.get(o.currency) ?? 0) + Math.max(0, o.total - (o.giftCardAmount ?? 0)));
  }

  const save = async () => {
    setBusy(true);
    const results: Result[] = [];
    for (let i = 0; i < orders.length; i += 5) {
      results.push(...await Promise.all(orders.slice(i, i + 5).map(async (order): Promise<Result> => {
        try {
          const changed = await apply(order, action, locationId, tags);
          return { id: order.id, number: order.number, status: changed ? "updated" : "skipped", message: changed ? "Updated" : "Already up to date" };
        } catch (error) {
          return { id: order.id, number: order.number, status: "failed", message: (error as Error).message };
        }
      })));
    }
    setResults(results);
    setBusy(false);
    onDone();
  };

  return <Modal title={titles[action]} wide onClose={onClose} closeDisabled={busy} dismissOnScrim={false}
    footer={results ? <button className="primary" onClick={onClose}>Done</button> : <>
      <button disabled={busy} onClick={onClose}>Cancel</button>
      <button className={action === "cancel" ? "danger" : "primary"} disabled={busy || !valid || (action === "capture" && !captureTotals.size)} onClick={save}>
        {busy ? "Updating orders..." : titles[action]}
      </button>
    </>}>
    {results ? <div className="nt-results">
      <p><b>{results.filter(({ status }) => status === "updated").length}</b> of {orders.length} orders updated.</p>
      <ul>{results.map(({ id, number, status, message }) =>
        <li className={status === "updated" ? "sent" : status} key={id}><b>#{number}</b><span>{message}</span></li>)}</ul>
    </div> : <>
      <p>{orders.length} selected {orders.length === 1 ? "order" : "orders"}</p>
      {tagAction && <div className="field"><label htmlFor="bulk-tags">Tags, separated by commas</label>
        <input id="bulk-tags" value={tagText} disabled={busy} onChange={(e) => setTagText(e.target.value)} />
        {!!tags.length && !valid && <p className="error">Enter up to 50 tags of at most 100 characters each.</p>}
      </div>}
      {action === "location" && <LocationForOrders orders={orders} value={locationId} onChange={setLocationId} />}
      {action === "request" && <p className="muted">Records a fulfilment request in UtsavVibe for each eligible order.</p>}
      {action === "cancel" && <p className="muted">Open orders will be cancelled. Card refunds are handled separately.</p>}
      {action === "capture" && <p className="muted">
        {captureTotals.size ? `Capture authorized Stripe payments up to ${[...captureTotals].map(([currency, amount]) => money(amount, currency)).join(" + ")}.`
          : "The selected orders do not show a pending Stripe payment."}
      </p>}
    </>}
  </Modal>;
}

export function OrderBulkActions({ orders, allSelected, toggleAll, showSelected, onShowSelected, onEmail, onWhatsApp, onClear, onDone }: {
  orders: Order[];
  allSelected: boolean;
  toggleAll: () => void;
  showSelected: boolean;
  onShowSelected: (value: boolean) => void;
  onEmail: () => void;
  onWhatsApp: () => void;
  onClear: () => void;
  onDone: () => void;
}) {
  const { can } = useCan();
  const [dialog, setDialog] = useState<{ action: Action | "labels"; orders: Order[] } | null>(null);
  const open = (action: Action | "labels") => setDialog({ action, orders });
  const print = (type: string) => {
    const params = new URLSearchParams({ ids: orders.map(({ id }) => id).join(","), type });
    window.open(`/admin/orders/print?${params}`, "_blank", "noopener,noreferrer");
  };

  return <>
    {orders.length > 0 && <div className="pl-bulk order-bulk" role="toolbar" aria-label="Selected order actions">
      <label><input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all orders" />{orders.length} selected</label>
      <Select value="" fallbackLabel="Print" aria-label="Print selected orders" onChange={(e) => print(e.target.value)}>
        <option value="label">Shipping labels</option>
        <option value="slip">Packing slips</option>
      </Select>
      <button onClick={() => open("labels")}>Create shipping labels</button>
      <Select value="" fallbackLabel="Mark as" aria-label="Mark selected orders" onChange={(e) => open(e.target.value as Action)}>
        {markActions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </Select>
      <button onClick={() => open("capture")}>Capture payments</button>
      <Select value="" fallbackLabel="More actions" aria-label="More order actions" onChange={(e) => open(e.target.value as Action)}>
        {moreActions.filter(([key]) => key !== "cancel" || can("orders.cancel")).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </Select>
      <button onClick={onEmail}>Email selected orders</button>
      <button onClick={onWhatsApp}>WhatsApp reminders</button>
      <label className="order-bulk-view"><input type="checkbox" checked={showSelected} onChange={(event) => onShowSelected(event.target.checked)} />Show selected only</label>
      <button className="link" onClick={onClear}>Clear</button>
    </div>}
    {dialog && (dialog.action === "labels"
      ? <BulkShippingLabels orders={dialog.orders} onClose={() => setDialog(null)} onDone={onDone} />
      : <ActivityDialog action={dialog.action} orders={dialog.orders} onClose={() => setDialog(null)} onDone={onDone} />)}
  </>;
}
