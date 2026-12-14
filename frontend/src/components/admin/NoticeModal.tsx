"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "./hooks";
import { Modal } from "./Modal";

export type NoticeOrder = { id: string; number: number; email: string | null; sent?: Record<string, string> };
type NoticeType = { id: string; name: string };
type Result = { id: string; number: number | null; status: string; error?: string };
type Preview = { subject: string; html: string; to: string | null; attachment: string | null; missingLink?: boolean };
const STATUS: Record<string, string> = {
  sent: "Sent", failed: "Failed", skipped: "Skipped", no_email: "No email address",
  already_sent: "Already sent or in progress", not_allowed: "Order unavailable", no_link: "No payment link",
  pickup_unavailable: "Pickup requires an open order with physical items",
  pickup_link_unavailable: "Booking link unavailable",
};

export function EmailFrame({ html, title }: { html: string; title: string }) {
  return <iframe className="nt-frame" title={title} sandbox=""
    srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">${html}`} />;
}

export function NoticeModal({ orders, onClose, onDone, initialType = "" }: {
  orders: NoticeOrder[]; onClose: () => void; onDone: () => void; initialType?: string;
}) {
  const { data: types, error: typeError } = useApi<NoticeType[]>("/orders/notification-types");
  const [type, setType] = useState(initialType);
  const [preview, setPreview] = useState<{ type: string; value: Preview } | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [sendError, setSendError] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  const first = orders.find((order) => order.email) ?? orders[0];
  const prev = preview?.type === type ? preview.value : null;

  useEffect(() => {
    if (!type) return;
    let active = true;
    api<Preview>(`/orders/${first.id}/notice-preview?${new URLSearchParams({ type })}`)
      .then((value) => { if (active) setPreview({ type, value }); })
      .catch((e) => { if (active) setPreviewError(e.message); });
    return () => { active = false; };
  }, [first.id, type]);

  const recipients = orders.filter((order) => order.email);
  const already = recipients.filter((order) => order.sent?.[type]).length;
  const recipientCount = recipients.length;
  const sendLabel = recipientCount > 0 && already === recipientCount ? "Send again" : "Send";
  const send = async () => {
    setBusy(true);
    setSendError("");
    try {
      const out = await api<{ results: Result[] }>("/orders/notify", {
        method: "POST", json: { ids: orders.map((order) => order.id), type }, toast: false,
      });
      setResults(out.results);
      onDone();
    } catch (e) {
      setSendError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={orders.length === 1 ? `Email order #${first.number}` : "Email selected orders"}
      onClose={onClose} wide dismissOnScrim={false} closeDisabled={busy}
      footer={results ? <><span /><button className="primary" onClick={onClose}>Done</button></> : <>
        <button onClick={onClose} disabled={busy}>Cancel</button>
        <button className="primary" disabled={busy || !types || !prev || !recipientCount || (orders.length === 1 && prev.missingLink)} onClick={send}>
          {busy ? "Sending…" : recipientCount > 0 ? `${sendLabel} to ${recipientCount} order${recipientCount === 1 ? "" : "s"}` : "Send email"}
        </button>
      </>}>
      {(typeError || previewError || sendError) && <div className="error" role="alert">{typeError || previewError || sendError}</div>}
      {results ? <div className="nt-results">
        <p><b>{results.filter((result) => result.status === "sent").length}</b> of {results.length} sent.</p>
        <ul>{results.map((result) => (
          <li key={result.id} className={result.status}><b>#{result.number ?? orders.find((order) => order.id === result.id)?.number}</b>
            <span>{STATUS[result.status] ?? result.status}{result.error && ` · ${result.error}`}</span></li>
        ))}</ul>
      </div> : <>
        <label className="field">Email type
          <select value={type} disabled={busy || !types} onChange={(e) => {
            setType(e.target.value);
            setPreview(null);
            setPreviewError("");
            setSendError("");
          }}>
            <option value="" disabled>{types ? "Choose an email type" : "Loading templates…"}</option>
            {types?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <div className="nt-facts">
          <span><b>{orders.length}</b> order{orders.length === 1 ? "" : "s"} selected</span>
          {recipients.length < orders.length && <span className="warn">{orders.length - recipients.length} without an email address</span>}
          {already > 0 && <span className="warn">{already} already received this email</span>}
        </div>
        {type === "pickup_booking_invitation" && <p className="muted">Each customer receives a private link to choose a pickup date and time for their own order.</p>}
        {type === "pickup_ready" && <p className="muted">Sending this email also marks eligible orders as ready for pickup.</p>}
        {prev ? <>
          <div className="nt-subject">
            <div><small>{orders.length === 1 ? "To" : `Preview for order #${first.number}`}</small>{prev.to ?? "No email address"}</div>
            <div><small>Subject</small>{prev.subject}</div>
            {prev.attachment && <div><small>Attachment</small>{prev.attachment}</div>}
          </div>
          {prev.missingLink && <p className="warn">Order #{first.number} has no payment link.</p>}
          <EmailFrame title="Email preview" html={prev.html} />
        </> : type && !previewError && !typeError && <p className="muted">Loading preview…</p>}
      </>}
    </Modal>
  );
}
