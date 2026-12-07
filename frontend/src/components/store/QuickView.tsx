"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { money } from "@/lib/api";
import type { StoreProduct } from "@/lib/store";
import { listingHref, listingImage } from "@/lib/productListings";
import { useCart } from "./cart";
import { WishButton } from "./wishlistContext";
import { track } from "@/lib/track";
import { liveStock } from "@/lib/liveStock";

// Pick a variant and add to cart without leaving the list.
export function QuickView({ product: p, market, initialVariantId, onClose }: { product: StoreProduct; market: string; initialVariantId?: string; onClose: () => void }) {
  const { add, lines } = useCart();
  const [live, setLive] = useState<Record<string, number | null>>({}); // live stock per variant (null = unlimited)
  const [note, setNote] = useState("");
  const first = p.variants.find((v) => v.id === initialVariantId) ?? p.variants.find((v) => v.inStock) ?? p.variants[0];
  const [vid, setVid] = useState(first?.id ?? "");
  const [added, setAdded] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const v = p.variants.find((x) => x.id === vid) ?? first;
  const inCart = lines.find((l) => l.variantId === v?.id)?.quantity ?? 0;
  const cap = v ? (v.id in live ? live[v.id] : v.stockLeft ?? null) : null;
  const full = cap != null && cap > 0 && inCart >= cap; // everything left is already in the cart
  const gone = !v?.inStock || cap === 0;
  const img = listingImage({ product: p, variant: v ?? null })?.url;

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = ""; prev?.focus(); };
  }, [onClose]);

  return (
    <div className="qv-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="qv" role="dialog" aria-modal="true" aria-label={`Quick view: ${p.title}`} tabIndex={-1} ref={box}>
        <button type="button" className="qv-x" aria-label="Close" onClick={onClose}>×</button>
        <div className="qv-img">{img ? <img src={img} alt={p.title} /> : <div className="qv-ph">{p.title.slice(0, 2).toUpperCase()}</div>}</div>
        <div className="qv-body">
          <h3>{p.title}</h3>
          {v?.price != null && <div className="qv-price">{money(v.price, p.currency)}{v.compareAt ? <s>{money(v.compareAt, p.currency)}</s> : null}</div>}
          <p className="qv-desc">{p.description.slice(0, 220)}{p.description.length > 220 ? "…" : ""}</p>
          {p.variants.length > 1 && (
            <div className="qv-opts" role="radiogroup" aria-label="Choose an option">
              {p.variants.map((x) => <button type="button" key={x.id} role="radio" aria-checked={x.id === vid} className={x.id === vid ? "on" : ""} onClick={() => { setVid(x.id); setAdded(false); }}>{x.title}</button>)}
            </div>
          )}
          <div className="qv-actions">
            <button type="button" className="primary" disabled={gone || full || v?.price == null} onClick={async () => {
              if (!v) return;
              setNote("");
              const st = await liveStock(market, v.id, inCart + 1); // last look at the live stock
              if (st) { setLive((m) => ({ ...m, [v.id]: st.available })); if (!st.ok) { setNote(st.available ? `Only ${st.available} left, and ${inCart} already in your cart.` : "Sorry, this was just sold out."); return; } }
              add({ variantId: v.id, title: v.title === "Default" ? p.title : `${p.title} — ${v.title}`, image: v.imageUrl ?? p.images[0]?.thumbUrl });
              setAdded(true);
              track("add_to_cart", { data: { currency: p.currency, value: (v.price ?? 0) / 100, items: [{ item_id: v.id, item_name: p.title, price: (v.price ?? 0) / 100, quantity: 1 }] } });
            }}>{gone ? "Sold out" : full ? "All in your cart" : added ? "Added ✓" : "Add to cart"}</button>
            {note && <span className="error" role="alert">{note}</span>}
            <WishButton id={p.id} title={p.title} />
            {added && <Link href={`/${market}/cart`} className="qv-link">View cart</Link>}
          </div>
          <Link href={listingHref(market, p, v)} className="variant-details">View Details</Link>
        </div>
      </div>
    </div>
  );
}
