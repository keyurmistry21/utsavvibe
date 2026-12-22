"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/components/admin/hooks";
import { referralCurrencies, type ReferralSettings } from "../../../../../../shared/referralTerms";

const fields = [
  ["minimum", "Minimum subtotal"],
  ["maximum", "Maximum discount"],
  ["reward", "Sender reward"],
] as const;

export default function Referrals() {
  const { data, error } = useApi<ReferralSettings>("/settings/referrals");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [saved, setSaved] = useState<ReferralSettings>();
  const config = saved ?? data;
  async function update(changes: Partial<ReferralSettings>) {
    if (!config) return;
    setBusy(true);
    setFailure("");
    try {
      setSaved(await api<ReferralSettings>("/settings/referrals", {
        method: "PUT", json: { enabled: config.enabled, ...changes }, toast: "Referral settings saved",
      }));
    } catch (e) { setFailure((e as Error).message); }
    finally { setBusy(false); }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!config) return;
    const form = new FormData(event.currentTarget);
    const amounts = structuredClone(config.amounts);
    for (const currency of referralCurrencies) {
      for (const [field] of fields) amounts[currency][field] = Math.round(Number(form.get(currency + field)) * 100);
    }
    void update({ amounts, percent: Number(form.get("percent")), days: Number(form.get("days")) });
  }
  return <>
    <div className="pagehead"><h2>Refer &amp; Earn</h2></div>
    {(failure || error) && <p role="alert" className="error">{failure || error}</p>}
    {!config ? !error && <p>Loading…</p> : <>
      <section className="card">
        <label className="check"><input type="checkbox" role="switch" checked={config.enabled} disabled={busy}
          onChange={e => void update({ enabled: e.target.checked })} /> Enable Refer &amp; Earn · {config.enabled ? "On" : "Off"}</label>
        <p className="muted">The switch saves immediately. Turning it off stops new referrals. Existing orders keep their original rewards and issued cards remain valid.</p>
      </section>
      <form className="card" onSubmit={save}>
        <h3>Referral terms</h3>
        <p>Friends receive a discount on their first qualifying order. The sender earns a gift card after fulfilment. Cancelled or refunded orders do not qualify.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(195px,1fr))", gap: 16 }}>
          <div className="field"><label htmlFor="percent">Friend discount (%)</label>
            <input id="percent" name="percent" type="number" required min={1} max={99} defaultValue={config.percent} /></div>
          <div className="field"><label htmlFor="days">Days after fulfilment</label>
            <input id="days" name="days" type="number" required min={0} max={365} defaultValue={config.days} /></div>
        </div>
        <p className="muted">Enter amounts in each currency. Set the minimum subtotal to 0 for no minimum.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 20 }}>
          {referralCurrencies.map(currency => <section key={currency}>
            <h3>{currency}</h3>
            {fields.map(([key, label]) => <div className="field" key={key}>
              <label htmlFor={currency + key}>{label}</label>
              <input type="number" aria-label={currency + " " + label} id={currency + key} name={currency + key}
                min={key === "minimum" ? 0 : 0.01} max={1000000} step="0.01" required defaultValue={(config.amounts[currency][key] / 100).toFixed(2)} />
            </div>)}
          </section>)}
        </div>
        <button type="submit" className="primary" disabled={busy}>Save referral terms</button>
      </form>
    </>}
  </>;
}
