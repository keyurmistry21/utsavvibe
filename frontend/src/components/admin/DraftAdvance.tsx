"use client";

import { useState } from "react";
import { money, toMinor } from "@/lib/api";
import { usePrebook } from "../store/usePrebook";

export type Advance = {
  amount: number; expectedTotal: number; currency: string; method: string; notify: boolean;
};

export function DraftAdvance({ total, currency, market, locationId, disabled, email, hasLink, submit }: {
  total: number; currency: string; market: string; locationId?: string; disabled?: boolean;
  email?: string | null; hasLink?: boolean; submit: (advance: Advance) => Promise<unknown>;
}) {
  const rate = usePrebook(market, locationId);
  const [mode, setMode] = useState<"amount" | "percent" | null>(null);
  const [value, setValue] = useState("");
  const [method, setMethod] = useState("cash");
  const [notify, setNotify] = useState(false);
  const [busy, setBusy] = useState(false);
  const percent = mode ? mode === "percent" : !!rate && rate < 100;
  const input = mode ? value : percent ? String(rate) : "";
  const amount = percent ? Math.round(total * Number(input) / 100) : toMinor(input);
  const valid = /^\d+(\.\d{1,2})?$/.test(input) && amount > 0 && amount < total;
  return <details style={{ marginTop: 16 }}>
    <summary style={{ cursor: "pointer", fontWeight: 600 }}>Record advance payment</summary>
    <p className="muted">Enter only money already received. This creates an open order and deducts stock.</p>
    {hasLink && <p>The existing Stripe payment link will be closed.</p>}
    <div className="actions">
      <label>Advance by
        <select value={percent ? "percent" : "amount"} onChange={e => {
          setMode(e.target.value === "percent" ? "percent" : "amount");
          setValue(e.target.value === "percent" && rate && rate < 100 ? String(rate) : "");
        }}>
          <option value="amount">Amount ({currency})</option>
          <option value="percent">Percentage</option>
        </select>
      </label>
      <label>{percent ? "Percentage (%)" : "Amount received"}
        <input inputMode="decimal" value={input} onChange={e => {
          setMode(percent ? "percent" : "amount"); setValue(e.target.value);
        }} placeholder="0.00" style={{ maxWidth: 130 }} />
      </label>
      <label>Payment method
        <select value={method} onChange={e => setMethod(e.target.value)}>
          <option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option>
        </select>
      </label>
    </div>
    {valid ? <p aria-live="polite">Received <b>{money(amount, currency)}</b> · Balance due <b>{money(total - amount, currency)}</b></p>
      : <p className="muted">Enter an advance greater than zero and less than {money(total, currency)}.</p>}
    {email && <label className="check"><input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} />Email confirmation to {email}</label>}
    <button type="button" className="primary" disabled={!valid || disabled || busy} onClick={async () => {
      if (!confirm("Record " + money(amount, currency) + " received by " + method.replace("_", " ") + " and create the order? Balance due " + money(total - amount, currency) + ".")) return;
      setBusy(true);
      try { await submit({ amount, expectedTotal: total, currency, method, notify: !!email && notify }); }
      finally { setBusy(false); }
    }}>Create order with advance</button>
  </details>;
}
