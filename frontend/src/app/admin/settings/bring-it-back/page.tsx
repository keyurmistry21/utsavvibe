"use client";

import { useState } from "react";
import { restockLimit, restockBatches } from "../../../../../../shared/restock";
import { api } from "@/lib/api";
import { internationalNumber, orderWhatsAppUrl } from "@/lib/orderWhatsApp";
import { Modal } from "@/components/admin/Modal";
import { EmailFrame } from "@/components/admin/NoticeModal";
import { WhatsAppMessagePreview } from "@/components/admin/WhatsAppMessagePreview";
import { useApi } from "@/components/admin/hooks";

type Store = { market: string; locationId: string | null; locationName: string | null };
type Entry = Store & { id: string; createdAt: string; productName: string; email: string; phone: string; country: string; region: string; city: string };
type Results = { rows: Entry[]; total: number; stores: Store[]; countries: string[] };

type Preview = { id: string; text: string; country?: string; html?: string; subject?: string };
type Result = { id: string; status: string; error?: string };
const endpoint = "/settings/restock/notify";

function EmailPreview({ preview, single }: { preview: Preview; single: boolean }) {
  const [open, setOpen] = useState(single);
  return <details open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{preview.subject}</summary>
    {open && <EmailFrame html={preview.html!} title={preview.subject!} />}
  </details>;
}

function Chat({ row, preview }: { row: Entry; preview: Preview }) {
  const [override, setOverride] = useState<string>();
  const [opened, setOpened] = useState("");
  const number = internationalNumber(override ?? row.phone, override === undefined ? preview.country?.toUpperCase() : undefined);
  const href = number && preview.text.trim() ? orderWhatsAppUrl(number, preview.text) : "";
  return <>
    <label className="field">WhatsApp number for this message
      <input type="tel" value={override ?? row.phone} onChange={e => setOverride(e.target.value)} />
    </label>
    {href ? <a className="btn-link" href={href} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(href)}>
      {opened === href ? "Open chat again" : "Open WhatsApp"} +{number}
    </a> : <p className="error">{number ? "Message is empty" : "Enter a valid number including country code"}</p>}
    <WhatsAppMessagePreview text={preview.text} />
  </>;
}

function Actions({ rows }: { rows: Entry[] }) {
  const [dialog, setDialog] = useState<{ whatsapp: boolean; entries: Entry[] }>();
  const [previews, setPreviews] = useState<Preview[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [prepared, setPrepared] = useState(0);
  async function prepare(whatsapp: boolean) {
    setDialog({ whatsapp, entries: rows });
    setBusy(true);
    setPreviews([]);
    setPrepared(0);
    setResults([]);
    setError("");
    try {
      const messages: Preview[] = [];
      for (const ids of restockBatches(rows.map(r => r.id), 100)) {
        messages.push(...await api<Preview[]>(endpoint, { method: "POST", toast: false,
          json: { ids, action: whatsapp ? "whatsapp" : "preview" } }));
        setPrepared(messages.length);
      }
      setPreviews(messages);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function send(entries: Entry[]) {
    setBusy(true);
    try {
      for (const ids of restockBatches(entries.map(r => r.id), 10)) {
        const batch = await api<Result[]>(endpoint, { method: "POST", toast: false,
          json: { ids, action: "email" } });
        setResults(previous => [...previous, ...batch]);
      }
    } catch (e) { setError((e as Error).message + " Check email logs before retrying."); }
    finally { setBusy(false); }
  }
  return <div className="actions">
    <button disabled={!rows.length} onClick={() => prepare(false)}>Email</button>
    <button disabled={!rows.length} onClick={() => prepare(true)}>WhatsApp</button>
    {dialog && <Modal title={"Bring It Back - " + (dialog.whatsapp ? "WhatsApp" : "Email")} wide
      closeDisabled={busy} onClose={() => setDialog(undefined)}
      footer={<>
        <button disabled={busy} onClick={() => setDialog(undefined)}>Close</button>
        {!dialog.whatsapp && !results.length && <button className="primary"
          disabled={busy || !!error || !previews.length} onClick={() => send(dialog.entries)}>
          Send {dialog.entries.length} {dialog.entries.length === 1 ? "email" : "emails"}
        </button>}
      </>}>
      {busy && <p role="status">{previews.length ? "Sending emails. Keep this tab open. " + results.length : "Preparing previews... " + prepared} of {dialog.entries.length}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {dialog.whatsapp && <p>Open each chat and press Send in WhatsApp. Only contact customers who agreed to WhatsApp updates.</p>}
      {results.length > 0 && <p role="status">{results.filter(r => r.status === "sent").length} of {results.length} emails sent</p>}
      {dialog.entries.map(row => {
        const preview = previews.find(p => p.id === row.id);
        const result = results.find(r => r.id === row.id);
        if (!preview) return null;
        return <section key={row.id} className="card">
          <b>{row.productName}</b> &middot; {row.email}
          {result ? <p className={result.status === "sent" ? "" : "error"}>{result.status} {result.error}</p>
            : dialog.whatsapp ? <Chat row={row} preview={preview} />
            : <EmailPreview preview={preview} single={dialog.entries.length === 1} />}
        </section>;
      })}
    </Modal>}
  </div>;
}

function midnight(date: string, next = false) {
  const d = new Date(date + "T00:00:00");
  if (next) d.setDate(d.getDate() + 1);
  return d.toISOString();
}

export default function RestockRequests() {
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [market, setMarket] = useState("");
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApi<Results>("/settings/restock?page=" + page + "&" + query);
  const chosen = data?.rows.filter(r => selected.includes(r.id)) ?? [];
  const stores = data?.stores.filter(s => s.locationId && (!market || s.market === market)) ?? [];
  return <>
    <div className="pagehead"><h2>Bring It Back</h2>
      <div className="actions">
        <a className="btn-link" href={`/api/admin/settings/restock/export.csv?${query}`} download>Export CSV</a>
        <button onClick={reload}>Refresh</button>
      </div></div>
    <section className="card">
      <form className="actions" style={{ flexWrap: "wrap", alignItems: "end", gap: 12 }}
        onReset={() => { setSelected([]); setPage(1); setMarket(""); setQuery(""); }}
        onSubmit={event => {
          event.preventDefault();
          setSelected([]);
          const params = new URLSearchParams();
          for (const [key, value] of new FormData(event.currentTarget)) {
            if (typeof value !== "string" || !value) continue;
            params.set(key, key === "from" || key === "until" ? midnight(value, key === "until") : value);
          }
          setPage(1);
          setQuery(params.toString());
        }}>
        <label className="field">Search<input name="q" type="search" maxLength={254} placeholder="Product, email, phone or city" /></label>
        <label className="field">From<input name="from" type="date" /></label>
        <label className="field">Through<input name="until" type="date" /></label>
        <label className="field">Market<select name="market" value={market} onChange={e => setMarket(e.target.value)}>
          <option value="">All markets</option>
          {Array.from(new Set(data?.stores.map(s => s.market))).map(m => <option key={m}>{m}</option>)}
        </select></label>
        <label className="field">Store<select name="location" key={market}>
          <option value="">All locations</option>
          {stores.map(s => <option key={s.market + s.locationId + s.locationName} value={s.locationId!}>{s.market} · {s.locationName}</option>)}
        </select></label>
        <label className="field">Visitor country<select name="country"><option value="">All countries</option>
          {data?.countries.map(c => <option key={c}>{c}</option>)}
        </select></label>
        <button className="primary">Apply filters</button><button type="reset">Clear</button>
      </form>
    </section>
    {error ? <p className="error">{error}</p> : !data ? <p>Loading requests…</p> :
      <section className="card">
        <h3>{data.total} {data.total === 1 ? "request" : "requests"}</h3>
        <div className="actions"><span>{chosen.length} selected</span><Actions rows={chosen} /></div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ minWidth: 940, width: "100%" }}>
            <thead><tr><th><input type="checkbox" aria-label="Select all on this page"
              checked={!!data.rows.length && chosen.length === data.rows.length}
              onChange={e => setSelected(e.target.checked ? data.rows.map(r => r.id) : [])} /></th><th>Date and time</th><th>Product and variant</th><th>Email</th><th>Phone</th><th>Market</th><th>Store</th><th>Visitor location (approx.)</th><th>Actions</th></tr></thead>
            <tbody>{data.rows.map(row => <tr key={row.id}>
              <td><input type="checkbox" aria-label={"Select " + row.productName + " for " + row.email}
                checked={selected.includes(row.id)} onChange={e => setSelected(e.target.checked ? [...selected, row.id] : selected.filter(id => id !== row.id))} /></td>
              <td>{new Date(row.createdAt).toLocaleString()}</td><td>{row.productName}</td>
              <td><a href={"mailto:" + row.email}>{row.email}</a></td><td>{row.phone}</td>
              <td>{row.market}</td><td>{row.locationName || "No store"}</td>
              <td>{[row.city, row.region, row.country].filter(Boolean).join(", ") || "Unknown"}</td>
            <td><Actions rows={[row]} /></td></tr>)}</tbody>
          </table>
        </div>
        {!data.rows.length && <p>No matching restock requests.</p>}
        {data.total > restockLimit && <div className="actions">
          <button disabled={page === 1} onClick={() => { setSelected([]); setPage(page - 1); }}>Previous</button>
          <span>Page {page} of {Math.ceil(data.total / restockLimit)}</span>
          <button disabled={page * restockLimit >= data.total} onClick={() => { setSelected([]); setPage(page + 1); }}>Next</button>
        </div>}
      </section>}
  </>;
}
