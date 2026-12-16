"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { StoreProduct, StoreVariant } from "@/lib/store";
import styles from "./Restock.module.css";

type Props = { market: string; product: StoreProduct; variant: StoreVariant; locationId?: string; className?: string };
type Store = { id: string; name: string };

export function Restock(props: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-haspopup="dialog" className={props.className || "variant-details"} onClick={() => setOpen(true)}>
      <span>Bring is back</span>
    </button>
    {open && createPortal(<RequestDialog {...props} key={props.variant.id} close={() => setOpen(false)} />, document.body)}
  </>;
}

function RequestDialog({ product, variant, market, locationId, close }: Props & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [stores, setStores] = useState<Store[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const title = !variant.title || /^default( title)?$/i.test(variant.title) ? product.title : product.title + " — " + variant.title;

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const controller = new AbortController();
    fetch("/api/store/restock/" + encodeURIComponent(market) + "/locations", { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        setStores(await response.json());
      }).catch(() => { if (!controller.signal.aborted) setError("Could not load stores. Close and try again."); });
    return () => { controller.abort(); dialog.close(); };
  }, [market]);

  return <dialog ref={ref} aria-labelledby={heading} className={styles.dialog}
    onKeyDown={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <button type="button" aria-label="Close" className={styles.close} disabled={busy} onClick={close}>×</button>
    <strong className={styles.label}>Bring is back</strong>
    <h2 id={heading}>{title}</h2>
    {sent ? <div role="status">
      <p>Thank you! We’ve received your restock request.</p>
      <button className={styles.submit} onClick={close}>Done</button>
    </div> : <form onSubmit={async e => {
      e.preventDefault();
      if (busy || !stores) return;
      const data = new FormData(e.currentTarget);
      setBusy(true);
      setError("");
      try {
        const response = await fetch("/api/store/restock", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ market, variantId: variant.id, email: data.get("email"), phone: data.get("phone"),
            locationId: data.get("location") || stores[0]?.id }),
        });
        const result = await response.json();
        if (!response.ok || !result.ok) setError(result.error || "Could not send your request. Please try again.");
        else setSent(true);
      } catch { setError("Could not send your request. Please try again."); }
      finally { setBusy(false); }
    }}>
      <p>Leave your details so our team can contact you about this item.</p>
      <label>Email<input autoComplete="email" type="email" name="email" required maxLength={254} /></label>
      <label>Phone number<input autoComplete="tel" type="tel" name="phone" required maxLength={40} /></label>
      {stores && stores.length > 1 && <label>Preferred location
        <select name="location" required defaultValue={locationId || ""}>
          <option value="">Choose a store</option>
          {stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>}
      {stores?.length === 1 && <p>Store · {stores[0].name}</p>}
      {error && <p role="alert" style={{ color: "#a22222" }}>{error}</p>}
      <button className={styles.submit} disabled={!stores || busy}>{busy ? "Sending…" : "Submit request"}</button>
    </form>}
  </dialog>;
}
