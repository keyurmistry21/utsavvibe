"use client";

import { useState } from "react";
import { download, money } from "@/lib/api";
import { Badge, useApi } from "./hooks";
import { EmailFrame } from "./NoticeModal";
import { Modal } from "./Modal";

export type EmailLogSummary = {
  id: string; kind: string; templateName: string | null; toEmail: string; subject: string;
  status: string; error: string | null; createdAt: string; sentAt: string | null;
};

type SavedEmail = EmailLogSummary & {
  htmlBody: string | null;
  previewHtml?: string;
  textBody: string | null;
  products: { title: string; quantity: number; unitPrice: number; currency: string }[] | null;
  attachments: { index: number; filename: string }[];
};

export const emailLabel = (entry: EmailLogSummary) => entry.templateName ?? entry.kind.replace(/_/g, " ").replace(/^./, (first) => first.toUpperCase());
export const emailTime = (entry: EmailLogSummary) => new Date(entry.sentAt ?? entry.createdAt).toLocaleString();

export function OrderEmailDialog({ orderId, emailId, onClose }: { orderId: string; emailId: string; onClose: () => void }) {
  const path = `/orders/${orderId}/emails/${emailId}`;
  const { data: entry, error } = useApi<SavedEmail>(path);
  const [downloadError, setDownloadError] = useState("");
  return <Modal title={entry?.subject ?? "Saved email"} onClose={onClose} wide>
    {error && <div className="error" role="alert">{error}</div>}
    {!entry && !error && <p className="muted" role="status">Loading saved email…</p>}
    {entry && <>
      <div className="nt-subject">
        <div><small>Type</small>{emailLabel(entry)}</div>
        <div><small>To</small>{entry.toEmail || "No recipient"}</div>
        <div><small>{entry.status === "sent" ? "Sent" : "Attempted"}</small>{emailTime(entry)}</div>
        <div><small>Status</small><Badge value={entry.status} /></div>
      </div>
      {(entry.error || downloadError) && <div className="error" role="alert">{downloadError || entry.error}</div>}
      {entry.products && <details className="notification-details">
        <summary>Products ({entry.products.length})</summary>
        <ul>{entry.products.map((item, index) => <li key={index}>{item.quantity} × {item.title} · {money(item.unitPrice, item.currency)} each</li>)}</ul>
      </details>}
      {entry.attachments.map((file) => <button key={file.index} onClick={() => {
        setDownloadError("");
        download(`${path}/attachments/${file.index}`, file.filename).catch((e) => setDownloadError(e.message));
      }}>{file.filename}</button>)}
      {entry.htmlBody && <EmailFrame html={entry.previewHtml ?? entry.htmlBody} title="Saved email content" />}
      {entry.textBody && <details className="notification-details" open={!entry.htmlBody}><summary>Plain-text version</summary><pre>{entry.textBody}</pre></details>}
      {!entry.htmlBody && !entry.textBody && <p className="muted">{entry.status === "sent" ? "The original content was not saved for this email." : "No rendered content was saved for this attempt."}</p>}
    </>}
  </Modal>;
}
