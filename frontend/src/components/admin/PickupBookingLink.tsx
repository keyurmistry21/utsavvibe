"use client";

import { useState } from "react";
import { api } from "@/lib/api";

export function PickupBookingLink({ orderId, hasLocation }: { orderId: string; hasLocation: boolean }) {
  const [link, setLink] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");

  async function generate() {
    setBusy(true);
    setFeedback("");
    try {
      const result = await api<{ path: string; expiresAt: string }>("/orders/" + orderId + "/pickup-link", { method: "POST", toast: false });
      setLink(new URL(result.path, window.location.origin).href);
      setExpiresAt(result.expiresAt);
    } catch (error) {
      setFeedback((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setFeedback("Booking link copied.");
    } catch {
      setFeedback("Select and copy the link from the field.");
    }
  }

  return <div style={{ marginTop: 16 }}>
    {hasLocation ? <>
      {link ? <div className="field">
        <label htmlFor="pickup-booking-link">Customer booking link</label>
        <input id="pickup-booking-link" readOnly value={link} onFocus={(event) => event.target.select()} />
        <div className="muted">Expires {new Date(expiresAt).toLocaleDateString()}</div>
        <div className="actions"><button type="button" onClick={() => void copy()}>Copy booking link</button></div>
      </div> : <><button type="button" disabled={busy} onClick={() => void generate()}>
        {busy ? "Generating…" : "Generate pickup booking link"}
      </button></>}
      {feedback && <p role="status">{feedback}</p>}
    </> : <p className="muted">Assign a store location to generate a booking link.</p>}
  </div>;
}
