"use client";

import { useState, type FormEvent } from "react";
import { api, money, type Order } from "@/lib/api";
import { Select } from "../Select";
import { Modal } from "./Modal";

const stages = [
  ["unfulfilled", "Unfulfilled"], ["requested", "Fulfilment requested"], ["in_progress", "In progress"], ["scheduled", "Scheduled"], ["on_hold", "On hold"],
  ["request_declined", "Request declined"], ["partially_fulfilled", "Partially fulfilled"],
] as const;

type Panel = "fulfillment" | "due" | "payment";
const localDateTime = (value?: string | null) => {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function WorkflowForm({ order, panel, onClose, onSaved }: { order: Order; panel: Panel; onClose: () => void; onSaved: () => void }) {
  const [stage, setStage] = useState(stages.find(([key]) => key === order.fulfillmentStatus)?.[0] ?? "unfulfilled");
  const [scheduledAt, setScheduledAt] = useState(localDateTime(order.fulfillmentScheduledAt));
  const [dueAt, setDueAt] = useState(localDateTime(order.paymentDueAt));
  const [quantities, setQuantities] = useState(() => Object.fromEntries(order.items.map((item) => [item.id, String(item.fulfilledQuantity ?? 0)])));
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const recordedAmount = order.manualPaidAmount ?? 0;
  const balance = order.total - recordedAmount;
  const path = `/orders/${order.id}`;
  const title = panel === "fulfillment" ? "Update fulfilment" : panel === "due" ? "Payment due date" : "Record manual payment";

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (panel === "fulfillment") {
        await api(`${path}/fulfillment`, { method: "PATCH", json: {
          stage,
          ...(stage === "scheduled" && { scheduledAt: new Date(scheduledAt).toISOString() }),
          ...(stage === "partially_fulfilled" && { items: order.items.map(({ id }) => ({ id, quantity: Number(quantities[id]) })) }),
        } });
      } else if (panel === "due") {
        await api(`${path}/payment-due`, { method: "PATCH", json: { dueAt: dueAt ? new Date(dueAt).toISOString() : null } });
      } else {
        await api(`${path}/manual-payment`, { method: "POST", json: { amount: Math.round(Number(amount) * 100), method, recordedAmount } });
      }
      onSaved();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return <Modal title={title} onClose={onClose} closeDisabled={busy}
    footer={<><button disabled={busy} onClick={onClose}>Cancel</button><button className="primary" type="submit" form="order-workflow" disabled={busy}>{busy ? "Saving…" : "Save"}</button></>}>
    <form id="order-workflow" onSubmit={save}>
      {error && <div className="error" role="alert">{error}</div>}
      {panel === "fulfillment" && <>
        <div className="field">
          <label htmlFor="fulfillment-stage">Fulfilment status</label>
          <Select id="fulfillment-stage" value={stage} onChange={(e) => setStage(e.target.value as typeof stage)} disabled={busy}>
            {stages.map(([key, label]) => <option key={key} value={key} disabled={key === "partially_fulfilled" && order.paymentStatus !== "paid"}>{label}</option>)}
          </Select>
        </div>
        {stage === "scheduled" && <div className="field"><label htmlFor="fulfillment-schedule">Scheduled date and time</label>
          <input id="fulfillment-schedule" type="datetime-local" value={scheduledAt} required onChange={(e) => setScheduledAt(e.target.value)} disabled={busy} />
        </div>}
        {stage === "partially_fulfilled" && <>
          <p className="muted">Enter the total quantity already fulfilled for each item.</p>
          {order.items.map(({ id, title, quantity }) => <div className="field" key={id}>
            <label htmlFor={`fulfilled-${id}`}>{title} ({quantity} ordered)</label>
            <input id={`fulfilled-${id}`} type="number" min={0} max={quantity} step={1} value={quantities[id]} required
              onChange={(e) => setQuantities({ ...quantities, [id]: e.target.value })} disabled={busy} />
          </div>)}
        </>}
      </>}
      {panel === "due" && <div className="field">
        <label htmlFor="order-due">Due date and time</label>
        <input id="order-due" type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} disabled={busy} />
        {dueAt && <button type="button" className="link" onClick={() => setDueAt("")} disabled={busy}>Clear due date</button>}
      </div>}
      {panel === "payment" && <>
        <p className="muted">Record a payment already received. Outstanding balance is {money(balance, order.currency)}.</p>
        <div className="field"><label htmlFor="manual-payment-amount">Amount received ({order.currency})</label>
          <input id="manual-payment-amount" type="number" min="0.01" max={balance / 100} step="0.01" value={amount} required onChange={(e) => setAmount(e.target.value)} disabled={busy} />
        </div>
        <div className="field"><label htmlFor="manual-payment-method">Payment method</label>
          <Select id="manual-payment-method" value={method} onChange={(e) => setMethod(e.target.value)} disabled={busy}>
            <option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option>
          </Select>
        </div>
      </>}
    </form>
  </Modal>;
}

export function OrderWorkflow({ order, onSaved }: { order: Order; onSaved: () => void }) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const awaitingPayment = order.paymentStatus === "pending";
  const canRecordPayment = awaitingPayment && order.total > (order.manualPaidAmount ?? 0)
    && !order.stripeSessionId && !order.stripePaymentIntentId && order.paymentMethod !== "stripe" && !order.giftCardAmount;

  return <section className="card">
    <h3>Order workflow</h3>
    {order.fulfillmentStatus === "scheduled" && order.fulfillmentScheduledAt && <p className="muted">Fulfilment scheduled for {new Date(order.fulfillmentScheduledAt).toLocaleString()}</p>}
    {awaitingPayment && order.paymentDueAt && <p className="muted">Payment due {new Date(order.paymentDueAt).toLocaleString()}</p>}
    {awaitingPayment && (order.manualPaidAmount ?? 0) > 0 && <p className="muted">{money(order.manualPaidAmount!, order.currency)} received · {money(order.total - order.manualPaidAmount!, order.currency)} outstanding</p>}
    <div className="actions">
      <button onClick={() => setPanel("fulfillment")}>Update fulfilment</button>
      {awaitingPayment && <button onClick={() => setPanel("due")}>Set due date</button>}
      {canRecordPayment && <button onClick={() => setPanel("payment")}>Record payment</button>}
    </div>
    {panel && <WorkflowForm order={order} panel={panel} onClose={() => setPanel(null)} onSaved={onSaved} />}
  </section>;
}
