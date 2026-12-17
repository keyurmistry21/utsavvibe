"use client";

import { useEffect, useRef, useState } from "react";
import type { CartLine } from "./cart";

export function cartDevice(market: string) {
  try {
    const storage = "cart-device:" + market.toUpperCase();
    const existing = localStorage.getItem(storage);
    if (existing && /^[a-f0-9]{64}$/.test(existing)) return existing;
    const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(storage, key);
    return key;
  } catch { return undefined; }
}

type Contact = { name: string; email?: string; phone?: string };
export function CartReminder({ market, lines, added }: { market: string; lines: CartLine[]; added: number }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const queue = useRef(Promise.resolve());
  const previous = useRef(lines);
  const lastAdd = useRef(0);
  const [email, setEmail] = useState(false);
  const [phone, setPhone] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dismissed = "cart-skip:" + market;

  function sync(items: CartLine[], prompt: boolean, contact?: Contact) {
    queue.current = queue.current.then(async () => {
      const key = cartDevice(market);
      if (!key) throw Error("Enable browser storage to save your cart.");
      const response = await fetch("/api/store/saved-cart", {
        method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
        body: JSON.stringify({ marketCode: market, key, contact, items: items.map(i => ({
          variantId: i.variantId, quantity: i.quantity, pricingLocationId: i.pricingLocation?.id, inheritedLocation: i.inheritedLocation,
        })) }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Could not save cart");
      if (contact && data.saved) dialog.current?.close();
      if (prompt && data.prompt && previous.current.length && !sessionStorage.getItem(dismissed)) {
        dialog.current?.showModal();
      }
    }).catch(e => { if (contact) setError(e.message); }).finally(() => { if (contact) setBusy(false); });
  }

  useEffect(() => {
    if (previous.current === lines) return;
    previous.current = lines;
    if (!lines.length) dialog.current?.close();
    sync(lines, added !== lastAdd.current);
    lastAdd.current = added;
  }, [lines, added]);
  useEffect(() => {
    const login = () => { if (previous.current.length) sync(previous.current, false); };
    window.addEventListener("cart-login", login);
    return () => window.removeEventListener("cart-login", login);
  }, [market]);

  return <dialog ref={dialog} aria-labelledby="save-cart-title"
    style={{ width: "min(420px,92vw)", padding: 24, border: 0, borderRadius: 16, margin: "auto", boxShadow: "0 12px 60px #0004" }}
    onClose={() => { try { sessionStorage.setItem(dismissed, "1"); } catch {} }}>
    <form style={{ display: "grid", gap: 14 }} onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      setError(""); setBusy(true);
      sync(lines, false, { name: String(fields.get("name") || ""),
        email: email ? String(fields.get("email")) : undefined,
        phone: phone ? String(fields.get("phone")).replace(/[\s()-]/g, "") : undefined });
    }}>
      <h2 id="save-cart-title">Save your cart for later?</h2>
      <p>Choose how we can remind you if you leave before checkout. Your saved cart expires after 30 days. You can also skip and keep shopping.</p>
      <label className="field">Name (optional)<input name="name" autoComplete="name" maxLength={80} /></label>
      <label><input type="checkbox" checked={email} onChange={e => setEmail(e.target.checked)} /> Email me a cart reminder</label>
      {email && <label className="field">Email<input type="email" name="email" required autoComplete="email" maxLength={254} /></label>}
      <label><input type="checkbox" checked={phone} onChange={e => setPhone(e.target.checked)} /> Send me a WhatsApp reminder</label>
      {phone && <label className="field">WhatsApp with country code<input type="tel" name="phone" required autoComplete="tel" placeholder="+91 98765 43210" maxLength={32} /></label>}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy || (!phone && !email)}>{busy ? "Saving..." : "Save my cart"}</button>
      <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>Skip</button>
    </form>
  </dialog>;
}
