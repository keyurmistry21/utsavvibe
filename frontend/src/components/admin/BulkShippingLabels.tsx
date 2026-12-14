"use client";

import { useState, type FormEvent } from "react";
import { api, money, type Order } from "@/lib/api";
import { Select } from "../Select";
import { Modal } from "./Modal";

type Rate = { id: string; carrier: string; service: string; amount: number; currency: string };
type Quote = { order: Order; rates: Rate[]; rateId: string; enabled: boolean; error?: string; bought?: boolean; labelUrl?: string };
type Parcel = { lengthCm: string; widthCm: string; heightCm: string; weightG: string };
const fields = [["lengthCm", "Length (cm)"], ["widthCm", "Width (cm)"], ["heightCm", "Height (cm)"], ["weightG", "Weight override (g)"]] as const;

export function BulkShippingLabels({ orders, onClose, onDone }: { orders: Order[]; onClose: () => void; onDone: () => void }) {
  const [parcel, setParcel] = useState<Parcel>({ lengthCm: "", widthCm: "", heightCm: "", weightG: "" });
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [phase, setPhase] = useState<"parcel" | "rates" | "results">("parcel");
  const [busy, setBusy] = useState(false);
  const chosen = quotes.filter(({ enabled, bought, rateId }) => enabled && !bought && rateId);
  const totals = new Map<string, number>();
  for (const { rates, rateId } of chosen) {
    const rate = rates.find(({ id }) => id === rateId);
    if (rate) totals.set(rate.currency, (totals.get(rate.currency) ?? 0) + rate.amount);
  }

  const fetchRates = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const results: Quote[] = [];
    for (let i = 0; i < orders.length; i += 4) {
      results.push(...await Promise.all(orders.slice(i, i + 4).map(async (order): Promise<Quote> => {
        try {
          const weightG = Number(parcel.weightG) || order.packageWeightG || order.items.reduce((sum, item) => sum + item.weightG * item.quantity, 0);
          if (!weightG) throw new Error("Enter a parcel weight for this order.");
          const { rates } = await api<{ rates: Rate[] }>(`/orders/${order.id}/shipping/rates`, { method: "POST", toast: false, json: {
            parcel: { lengthCm: Number(parcel.lengthCm), widthCm: Number(parcel.widthCm), heightCm: Number(parcel.heightCm), weightG },
          } });
          if (!rates.length) throw new Error("No carrier rates available.");
          return { order, rates, rateId: rates[0].id, enabled: true };
        } catch (error) {
          return { order, rates: [], rateId: "", enabled: false, error: (error as Error).message };
        }
      })));
    }
    setQuotes(results);
    setPhase("rates");
    setBusy(false);
  };

  const change = (id: string, values: Partial<Quote>) => setQuotes((current) =>
    current.map((quote) => quote.order.id === id ? { ...quote, ...values } : quote));

  const buy = async () => {
    setBusy(true);
    for (const quote of chosen) {
      try {
        const { labelUrl } = await api<{ labelUrl?: string }>(`/orders/${quote.order.id}/shipping/buy`,
          { method: "POST", toast: false, json: { rateId: quote.rateId } });
        change(quote.order.id, { bought: true, error: undefined, labelUrl });
      } catch (error) {
        change(quote.order.id, { error: (error as Error).message });
      }
    }
    setPhase("results");
    setBusy(false);
    onDone();
  };

  return <Modal title="Create shipping labels" wide onClose={onClose} closeDisabled={busy} dismissOnScrim={false} footer={
    phase === "parcel" ? <>
      <button disabled={busy} onClick={onClose}>Cancel</button>
      <button form="bulk-parcel" type="submit" className="primary" disabled={busy}>{busy ? "Getting rates..." : "Get carrier rates"}</button>
    </> : phase === "rates" ? <>
      <button disabled={busy} onClick={() => setPhase("parcel")}>Edit parcel</button>
      <button className="primary" disabled={busy || !chosen.length} onClick={buy}>
        {busy ? "Buying labels..." : `Buy ${chosen.length} ${chosen.length === 1 ? "label" : "labels"}`}
      </button>
    </> : <button className="primary" onClick={onClose}>Done</button>
  }>
    {phase === "parcel" ? <form id="bulk-parcel" onSubmit={fetchRates}>
      <p>Enter the parcel dimensions for the selected orders. Leave weight blank to use each order’s saved weight or item weights.</p>
      <div className="row">{fields.map(([key, label]) => <div key={key} className="field">
        <label htmlFor={`bulk-${key}`}>{label}</label>
        <input id={`bulk-${key}`} type="number" min="1" max={key === "weightG" ? 70000 : 300} step={key === "weightG" ? 1 : "any"}
          required={key !== "weightG"} disabled={busy} value={parcel[key]} onChange={(e) => setParcel({ ...parcel, [key]: e.target.value })} />
      </div>)}</div>
    </form> : <div className="nt-results">
      {phase === "rates" && <p>Review the rates before buying. {totals.size > 0 && <>Postage total <b>{[...totals].map(([currency, amount]) => money(amount, currency)).join(" + ")}</b>. Shippo charges this amount to your account.</>}</p>}
      {phase === "results" && <p><b>{quotes.filter(({ bought }) => bought).length}</b> of {orders.length} labels bought.</p>}
      <ul>{quotes.map(({ order, rates, rateId, enabled, error, bought, labelUrl }) => <li key={order.id} className={bought ? "sent" : error ? "failed" : undefined}>
        <b>#{order.number}</b>
        {bought ? <span>Label bought {labelUrl && /^https:\/\//i.test(labelUrl) &&
          <a className="lnk" href={labelUrl} target="_blank" rel="noopener noreferrer">Open label PDF</a>}</span> : error ? <span>{error}</span> : phase === "rates" ? <>
          <input type="checkbox" aria-label={`Buy shipping label for order #${order.number}`} checked={enabled} disabled={busy}
            onChange={(event) => change(order.id, { enabled: event.target.checked })} />
          <Select aria-label={`Carrier rate for order #${order.number}`} value={rateId} disabled={busy || !enabled}
            onChange={(event) => change(order.id, { rateId: event.target.value })}>
            {rates.map((rate) => <option key={rate.id} value={rate.id}>{rate.carrier} {rate.service} · {money(rate.amount, rate.currency)}</option>)}
          </Select>
        </> : <span>Skipped</span>}
      </li>)}</ul>
    </div>}
  </Modal>;
}
