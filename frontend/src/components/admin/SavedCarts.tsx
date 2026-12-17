"use client";

import { useState } from "react";
import { api, money } from "@/lib/api";
import { useCan } from "@/lib/perms";
import { internationalNumber, orderWhatsAppUrl } from "@/lib/orderWhatsApp";
import { restockBatches } from "../../../../shared/restock";
import { useApi } from "./hooks";
import { Modal } from "./Modal";
import { Switch } from "./Switch";
import { WhatsAppMessagePreview } from "./WhatsAppMessagePreview";

type Config = { enabled: boolean; hours: number; subject: string; email: string; whatsapp: string };
type Cart = { id: string; name: string; market: string; currency: string; updatedAt: string; due: boolean;
  email: string | null; phone: string | null; emailAt: string | null; whatsappAt: string | null;
  items: { title: string; quantity: number; unitPrice: number; image?: string }[] };
type Channel = "email" | "whatsapp";
type Result = { id: string; status: string; message?: string };
const path = "/integrations/saved-carts";

export function SavedCarts() {
  const { data, reload, error } = useApi<{ rows: Cart[]; config: Config; configured: boolean }>(path);
  const { can } = useCan();
  const manage = can("integrations.manage");
  const [edit, setEdit] = useState<Config>();
  const [selected, setSelected] = useState<string[]>([]);
  const [due, setDue] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [run, setRun] = useState<{ channel: Channel; rows: Cart[] }>();
  const [results, setResults] = useState<Result[]>([]);
  const [opened, setOpened] = useState<string[]>([]);
  const rows = data?.rows.filter(c => !due || c.due) ?? [];
  const chosen = rows.filter(c => selected.includes(c.id));
  async function save(config: Config) {
    setBusy(true); setIssue("");
    try {
      await api(path, { method: "PUT", json: config, toast: "Cart reminders saved" });
      setEdit(undefined); reload();
    } catch (e) { setIssue((e as Error).message); }
    finally { setBusy(false); }
  }
  function start(channel: Channel, carts: Cart[]) {
    setIssue(""); setResults([]); setOpened([]);
    setRun({ channel, rows: carts });
  }
  async function send(channel: Channel, carts: Cart[]) {
    setBusy(true);
    try {
      for (const ids of restockBatches(carts.map(c => c.id), channel === "email" ? 10 : 50)) {
        const batch = await api<Result[]>(path + "/send", { method: "POST", json: { channel, ids }, toast: false });
        setResults(old => [...old, ...batch]);
      }
    } catch (e) { setIssue((e as Error).message + " Refresh the list before retrying."); }
    finally { setBusy(false); setSelected([]); reload(); }
  }
  function actions(carts: Cart[]) {
    const emails = carts.filter(c => c.email && !c.emailAt);
    const chats = carts.filter(c => c.phone && !c.whatsappAt && internationalNumber(c.phone, c.market));
    return <div className="actions">
      <button disabled={!emails.length || !data?.configured} onClick={() => start("email", emails)}>Email ({emails.length})</button>
      <button disabled={!chats.length} onClick={() => start("whatsapp", chats)}>WhatsApp ({chats.length})</button>
    </div>;
  }
  return <section className="card" id="abandoned-carts">
    <div className="cardhead">
      <h3>Abandoned carts</h3>
      <div className="actions">
        <button onClick={reload}>Refresh</button>
        {manage && data && <button onClick={() => { setIssue(""); setEdit(data.config); }}>Settings and templates</button>}
      </div>
    </div>
    {error && <p className="error">{error}</p>}
    {data && <>
      <p>Before checkout &middot; Automatic email {data.config.enabled ? "on" : "off"} &middot; Due after {data.config.hours} hours without cart changes.</p>
      <p className="muted">Shows the latest 1,000 saved carts from the past 30 days. Manual reminders can go out early. Each channel requires consent.</p>
      {!data.configured && <p className="error">Check SMTP and storefront URL settings before sending.</p>}
      <div className="actions">
        <label><input type="checkbox" checked={due} onChange={e => { setDue(e.target.checked); setSelected([]); }} /> Due only</label>
        <span>{chosen.length} selected</span>{manage && actions(chosen)}
      </div>
      {!rows.length ? <p>No matching saved carts.</p> : <div style={{ overflowX: "auto", maxHeight: 480 }}>
        <table style={{ width: "100%" }}><thead><tr>
          <th><input type="checkbox" aria-label="Select all carts" checked={chosen.length === rows.length}
            onChange={e => setSelected(e.target.checked ? rows.map(c => c.id) : [])} /></th>
          <th>Last change</th><th>Customer</th><th>Cart</th><th>Reminders</th>
        </tr></thead><tbody>{rows.map(c => <tr key={c.id}>
          <td><input type="checkbox" aria-label={"Select cart " + c.id} checked={selected.includes(c.id)}
            onChange={e => setSelected(e.target.checked ? [...selected, c.id] : selected.filter(id => id !== c.id))} /></td>
          <td>{new Date(c.updatedAt).toLocaleString()}<br />{c.market} &middot; {c.due ? "Due" : "Waiting"}</td>
          <td>{c.name || "Shopper"}<br />{c.email || "No email opt-in"}<br />{c.phone || "No WhatsApp opt-in"}</td>
          <td>{c.items.map((item, index) => <div key={index}>{item.image && <img src={item.image} width={32} alt="" loading="lazy" />} {item.quantity} x {item.title} &middot; {money(item.unitPrice * item.quantity, c.currency)}</div>)}</td>
          <td>{c.emailAt && <div>Email sent {new Date(c.emailAt).toLocaleString()}</div>}
            {c.whatsappAt && <div>WhatsApp prepared {new Date(c.whatsappAt).toLocaleString()}</div>}
            {manage && actions([c])}</td>
        </tr>)}</tbody></table>
      </div>}
    </>}
    {edit && <Modal title="Cart reminders and templates" wide closeDisabled={busy} onClose={() => setEdit(undefined)}
      footer={<button className="primary" disabled={busy} onClick={() => save(edit)}>Save settings</button>}>
      <div className="actions"><Switch label="Automatic cart reminders" checked={edit.enabled} onChange={enabled => setEdit({ ...edit, enabled })} /> Automatic email</div>
      <label className="field">Hours after last cart change (1 to 336)<input type="number" min={1} max={336} value={edit.hours} onChange={e => setEdit({ ...edit, hours: Number(e.target.value) })} /></label>
      <p>Enabling this also schedules existing eligible carts. The server checks every 10 minutes.</p>
      <label className="field">Email subject<input value={edit.subject} onChange={e => setEdit({ ...edit, subject: e.target.value })} /></label>
      <label className="field">Email body (HTML or text)<textarea rows={5} value={edit.email} onChange={e => setEdit({ ...edit, email: e.target.value })} /></label>
      <p className="muted">Product details, a return button and an unsubscribe link are included automatically.</p>
      <label className="field">WhatsApp text<textarea rows={4} value={edit.whatsapp} onChange={e => setEdit({ ...edit, whatsapp: e.target.value })} /></label>
      <code>{"{{customer.first_name}} {{customer.name}} {{product.name}} {{store.name}} {{cart.link}}"}</code>
      {issue && <p className="error">{issue}</p>}
    </Modal>}
    {run && <Modal title={run.channel === "email" ? "Email cart reminders" : "WhatsApp cart reminders"} wide closeDisabled={busy}
      onClose={() => setRun(undefined)} footer={<>
        <button disabled={busy} onClick={() => setRun(undefined)}>Close</button>
        {!issue && !results.length && <button className="primary" disabled={busy} onClick={() => send(run.channel, run.rows)}>
          {run.channel === "email" ? "Send emails" : "Prepare chats"} ({run.rows.length})</button>}
      </>}>
      <p>{run.channel === "email" ? "Send now, including any selected carts still waiting for their scheduled time. Keep this tab open until complete." :
        "Open each prepared chat and press Send in WhatsApp before closing this window."}</p>
      {busy && <p>{results.length} of {run.rows.length} processed</p>}
      {issue && <p className="error">{issue}</p>}
      {run.rows.map(c => {
        const result = results.find(r => r.id === c.id);
        return <section key={c.id} className="card">
          <b>{run.channel === "email" ? c.email : c.phone}</b> {c.items.map(i => i.title).join(", ")} {result?.status}
          {result?.message && <>
            <WhatsAppMessagePreview text={result.message} />
            <a className="btn-link" target="_blank" rel="noopener noreferrer" onClick={() => setOpened(old => [...old, c.id])}
              href={orderWhatsAppUrl(internationalNumber(c.phone!, c.market)!, result.message)}>{opened.includes(c.id) ? "Open again" : "Open WhatsApp"}</a>
          </>}
        </section>;
      })}
    </Modal>}
  </section>;
}
