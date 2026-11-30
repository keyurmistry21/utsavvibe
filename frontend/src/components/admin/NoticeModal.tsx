"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Modal } from "./Modal";

export type NoticeType = "reminder" | "pickup" | "delivered" | "invoice";
export const NOTICES: { type: NoticeType; label: string; short: string; what: string }[] = [
  { type: "reminder", label: "Order reminder", short: "Reminded", what: "reminds customers about an order that is waiting or pending" },
  { type: "pickup", label: "Pickup ready", short: "Pickup mail", what: "tells customers their order is ready to collect" },
  { type: "delivered", label: "Delivered", short: "Delivered mail", what: "tells customers their order has been delivered" },
  { type: "invoice", label: "Invoice (PDF)", short: "Invoiced", what: "sends the invoice as a PDF attachment" },
];
type Pick = { id: string; number: number; email: string | null; sent?: Partial<Record<NoticeType, string>> };
type Result = { id: string; number: number | null; status: string; error?: string };
const STATUS: Record<string, string> = { sent: "Sent", failed: "Failed", skipped: "Not sent (email is not set up)", no_email: "No email address", already_sent: "Already sent before", not_allowed: "Not allowed" };

// Preview and send one kind of customer email to the chosen orders. The preview is the real email for the first order.
export function NoticeModal({ type, orders, onClose, onDone }: { type: NoticeType; orders: Pick[]; onClose: () => void; onDone: () => void }) {
  const meta = NOTICES.find((n) => n.type === type)!;
  const first = orders.find((o) => o.email) ?? orders[0];
  const [prev, setPrev] = useState<{ subject: string; html: string; to: string | null; attachment: string | null } | null>(null);
  const [err, setErr] = useState("");
  const [force, setForce] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  useEffect(() => { api<{ subject: string; html: string; to: string | null; attachment: string | null }>(`/orders/${first.id}/notice-preview?type=${type}`).then(setPrev).catch((e) => setErr(e.message)); }, [first.id, type]);

  const noEmail = orders.filter((o) => !o.email).length;
  const already = orders.filter((o) => o.sent?.[type]).length;
  const willSend = orders.filter((o) => o.email && (force || !o.sent?.[type])).length;
  const send = async () => {
    setBusy(true); setErr("");
    try {
      const r = await api<{ results: Result[] }>("/orders/notify", { method: "POST", json: { ids: orders.map((o) => o.id), type, force }, toast: false });
      setResults(r.results);
      const sent = r.results.filter((x) => x.status === "sent").length;
      if (sent) toast.success(`${meta.label} sent to ${sent} order${sent === 1 ? "" : "s"}`); else toast.info("Nothing was sent");
      onDone();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const count = (s: string) => results?.filter((r) => r.status === s).length ?? 0;

  return (
    <Modal title={`${meta.label} email`} onClose={onClose} wide dismissOnScrim={false}
      footer={results ? <><span /><button className="primary" onClick={onClose}>Done</button></> : <><button onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !willSend} onClick={send}>{busy ? "Sending…" : willSend ? `Send to ${willSend} customer${willSend === 1 ? "" : "s"}` : "Nothing to send"}</button></>}>
      {err && <div className="error">{err}</div>}
      {!results ? (
        <>
          <p style={{ marginTop: 0 }}>This email {meta.what}. Each customer gets their own order, and the store address shown is the one the order belongs to.</p>
          <div className="nt-facts">
            <span><b>{orders.length}</b> order{orders.length === 1 ? "" : "s"} selected</span>
            {noEmail > 0 && <span className="warn">{noEmail} without an email address will be skipped</span>}
            {already > 0 && <span className="warn">{already} already received this email</span>}
          </div>
          {already > 0 && <label className="check"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />Send again to the {already} that already got it</label>}
          {prev && <div className="nt-subject"><div><small>To</small>{orders.length === 1 ? prev.to ?? "no email address" : `${willSend} customers (preview for order #${first.number})`}</div><div><small>Subject</small>{prev.subject}</div>{prev.attachment && <div><small>Attachment</small>{prev.attachment}</div>}</div>}
          {prev ? <iframe className="nt-frame" title="Email preview" sandbox="" srcDoc={prev.html} /> : !err && <p className="muted">Loading the preview…</p>}
        </>
      ) : (
        <div className="nt-results">
          <p style={{ marginTop: 0 }}><b>{count("sent")}</b> sent{count("already_sent") ? `, ${count("already_sent")} already had it` : ""}{count("no_email") ? `, ${count("no_email")} without an email` : ""}{count("failed") + count("skipped") ? `, ${count("failed") + count("skipped")} not sent` : ""}.</p>
          <ul>{results.map((r) => <li key={r.id} className={r.status}><b>#{r.number ?? "?"}</b><span>{STATUS[r.status] ?? r.status}{r.error ? `: ${r.error}` : ""}</span></li>)}</ul>
        </div>
      )}
    </Modal>
  );
}
