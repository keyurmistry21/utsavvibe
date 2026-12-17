"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Switch } from "@/components/admin/Switch";
import { useApi } from "@/components/admin/hooks";

type Rule = { market: string; locationId: string | null; enabled: boolean; percent: number };
type Market = { code: string; name: string; locations: { id: string; name: string }[] };

export default function PrebookSettings() {
  const { data, error } = useApi<{ markets: Market[]; rules: Rule[] }>("/settings/prebook");
  const [rows, setRows] = useState<(Rule & { label: string })[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (data) setRows(data.markets.flatMap(m => [
      { id: null, name: "No store selected" }, ...m.locations
    ].map(l => ({
      market: m.code, locationId: l.id, label: l.name, enabled: false, percent: 25,
      ...data.rules.find(r => r.market === m.code && r.locationId === l.id)
    }))));
  }, [data]);
  function change(index: number, patch: Partial<Rule>) {
    setMessage("");
    setRows(rows.map((r, i) => i === index ? { ...r, ...patch } : r));
  }
  return <form style={{ maxWidth: 760 }} onSubmit={async e => {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/settings/prebook", { method: "PUT", json: { rules: rows.map(({ label, ...rule }) => rule) } });
      setMessage("Prebook settings saved.");
    } catch (err) { setMessage((err as Error).message); }
    finally { setBusy(false); }
  }}>
    <h2>Prebook</h2>
    <p>Choose the percentage collected at checkout. In a market with one active store, its rate also applies when no store is selected.</p>
    {error && <div className="error">{error}</div>}
    {data?.markets.map(m => <section className="card" key={m.code}>
      <h3>{m.name} ({m.code})</h3>
      {rows.map((r, i) => r.market === m.code && (r.locationId !== null || m.locations.length !== 1) && <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0" }}>
        <span style={{ flex: 1 }}>{r.label}</span>
        <Switch label={m.name + " " + r.label} checked={r.enabled} disabled={busy} onChange={enabled => change(i, { enabled })} />
        <label>Pay now <input style={{ width: 80 }} type="number" required min={1} max={100} value={r.percent || ""} disabled={busy} onChange={e => change(i, { percent: Number(e.target.value) })} /> %</label>
      </div>)}
    </section>)}
    <button className="btn primary" disabled={busy || !rows.length}>Save prebook settings</button>
    <p role="status">{message}</p>
  </form>;
}
