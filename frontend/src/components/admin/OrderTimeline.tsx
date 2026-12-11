"use client";

import { Fragment, useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useCan } from "@/lib/perms";
import type { OrderTimelinePage } from "../../../../shared/orderTimeline";
import { Badge } from "./hooks";
import { OrderEmailDialog } from "./OrderEmailDialog";

export function OrderTimeline({ orderId, tick }: { orderId: string; tick: number }) {
  const { can, user } = useCan();
  const path = `/orders/${orderId}/timeline`;
  const [page, setPage] = useState<OrderTimelinePage | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [emailId, setEmailId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [posting, setPosting] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const initials = (user?.name || user?.email || "Staff").trim().split(/\s+/).slice(0, 2).map((word) => word.charAt(0).toUpperCase()).join("");

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api<OrderTimelinePage>(path, { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) setPage(result);
    }).catch((e) => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [path, tick, reload]);

  async function post(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const comment = text.trim();
    if (!comment || posting) return;
    setPosting(true);
    setError("");
    try {
      await api(`${path}/comments`, { method: "POST", json: { text: comment }, toast: false });
      setText("");
      setReload((value) => value + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPosting(false);
    }
  }

  async function more() {
    const cursor = page?.next;
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const next = await api<OrderTimelinePage>(`${path}?${new URLSearchParams({ cursor })}`);
      setPage((current) => current?.next === cursor ? { rows: [...current.rows, ...next.rows], next: next.next } : current);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  }

  return <section className="card order-timeline" aria-label="Order timeline">
    <div className="cardhead"><h3>Timeline</h3></div>
    {can("orders.manage") && <form className="order-timeline-form" onSubmit={post}>
      <span className="order-timeline-avatar" aria-hidden="true">{initials}</span>
      <textarea aria-label="Staff comment" placeholder="Leave a staff comment…" rows={2} maxLength={3000} value={text}
        onChange={(event) => setText(event.target.value)} disabled={posting} />
      <p className="muted">Visible to staff with access to this order.</p>
      <button type="submit" className="primary" disabled={!text.trim() || posting}>{posting ? "Posting…" : "Post comment"}</button>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
    {!page && !error && <p className="muted" role="status">Loading timeline…</p>}
    {!!page?.rows.length && <ol className="order-timeline-list">
      {page.rows.map((entry, index) => {
        const date = new Date(entry.at);
        const previous = page.rows[index - 1];
        const newDay = !previous || new Date(previous.at).toDateString() !== date.toDateString();
        return <Fragment key={`${entry.source}:${entry.id}`}>
          {newDay && <li className="order-timeline-day">{date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}</li>}
          <li className="order-timeline-entry" data-source={entry.source}>
            <div className="order-timeline-entry-head">
              <strong>{entry.title}</strong>
              {entry.emailStatus && <Badge value={entry.emailStatus} />}
              <time dateTime={entry.at}>{date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time>
            </div>
            {entry.actor && <span className="muted">{entry.actor}</span>}
            {entry.detail && <p className="order-timeline-detail">{entry.detail}</p>}
            {entry.source === "email" && <button type="button" onClick={() => setEmailId(entry.id)}>View email</button>}
          </li>
        </Fragment>;
      })}
    </ol>}
    {page?.next && <button type="button" onClick={more} disabled={loadingMore}>{loadingMore ? "Loading…" : "Load older activity"}</button>}
    {emailId && <OrderEmailDialog orderId={orderId} emailId={emailId} onClose={() => setEmailId(null)} />}
  </section>;
}
