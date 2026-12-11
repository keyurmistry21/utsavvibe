"use client";

import { useEffect, useState } from "react";
import { api, download } from "@/lib/api";
import { useCan } from "@/lib/perms";
import { EmailFrame, NoticeModal, type NoticeOrder } from "./NoticeModal";
import { Badge } from "./hooks";
import { Modal } from "./Modal";
import { emailLabel, emailTime, OrderEmailDialog, type EmailLogSummary } from "./OrderEmailDialog";

type History = { rows: EmailLogSummary[]; next: string | null };

export function OrderEmails({ order, paid, draft, tick, onChanged }: {
  order: NoticeOrder; paid: boolean; draft: boolean; tick: number; onChanged: () => void;
}) {
  const { can } = useCan();
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState("");
  const [emailId, setEmailId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [notice, setNotice] = useState<NoticeOrder | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [opening, setOpening] = useState(false);
  const path = `/orders/${order.id}/emails`;

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api<History>(path, { signal: controller.signal }).then(setHistory)
      .catch((e) => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [path, tick]);

  const more = async () => {
    if (!history?.next) return;
    setLoadingMore(true);
    setError("");
    try {
      const batch = await api<History>(`${path}?${new URLSearchParams({ cursor: history.next })}`);
      setHistory((current) => current ? { rows: [...current.rows, ...batch.rows], next: batch.next } : batch);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  };

  const openNotice = async () => {
    setOpening(true);
    setError("");
    try {
      const sent = await api<Record<string, Record<string, string>>>(`/orders/notices?ids=${order.id}`);
      setNotice({ ...order, sent: sent[order.id] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOpening(false);
    }
  };

  const getFile = (url: string, name: string) => {
    setError("");
    download(url, name).catch((e) => setError(e.message));
  };

  return (
    <section className="card">
      <div className="cardhead">
        <h3>Customer emails</h3>
        <div className="cardactions">
          {can("orders.manage") && !draft && <button disabled={!order.email || opening} onClick={openNotice}>Send email</button>}
          {draft && <button onClick={() => api<{ subject: string; html: string }>(`/orders/${order.id}/email-preview?kind=${paid ? "order_confirmation" : "payment_link"}`)
            .then(setPreview).catch((e) => setError(e.message))}>Preview email</button>}
          <button onClick={() => getFile(`/orders/${order.id}/invoice.pdf`, `Invoice-UV-${order.number}.pdf`)}>Download invoice PDF</button>
        </div>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {!order.email && <p className="muted">This order has no customer email address.</p>}
      {!history && !error && <p className="muted">Loading email history…</p>}
      {history?.rows.length === 0 && <p className="muted">No emails recorded.</p>}
      {!!history?.rows.length && (
        <ul className="maillog">
          {history.rows.map((log) => (
            <li key={log.id}>
              <div><b>{emailLabel(log)}</b><div className="muted">{log.toEmail || "No recipient"} · {log.subject}</div></div>
              <div className="maillog-r">
                <Badge value={log.status} /><span className="muted">{emailTime(log)}</span>
                <button onClick={() => setEmailId(log.id)} aria-label={`View email: ${log.subject}`}>View</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {history?.next && <button disabled={loadingMore} onClick={more}>{loadingMore ? "Loading…" : "Load older emails"}</button>}
      {notice && <NoticeModal orders={[notice]} onClose={() => setNotice(null)} onDone={onChanged} />}
      {preview && <Modal title={preview.subject} onClose={() => setPreview(null)} wide><EmailFrame html={preview.html} title="Email preview" /></Modal>}
      {emailId && <OrderEmailDialog orderId={order.id} emailId={emailId} onClose={() => setEmailId(null)} />}
    </section>
  );
}
