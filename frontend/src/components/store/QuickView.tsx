"use client";
import { useAccess } from "./Access";

import { usePrebook } from "./usePrebook";
import { Restock } from "./Restock";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { money } from "@/lib/api";
import type { StoreProduct } from "@/lib/store";
import { listingCompareAt, listingHref, listingImage, listingStorePrice } from "@/lib/productListings";
import { useCart } from "./cart";
import { WishButton } from "./wishlistContext";
import { track } from "@/lib/track";
import { liveStock } from "@/lib/liveStock";

// Pick a variant and add to cart without leaving the list.
export function QuickView({ product: p, market, initialVariantId, onClose }: { product: StoreProduct; market: string; initialVariantId?: string; onClose: () => void }) {
  const {control,allowed} = useAccess();
  const { add, lines } = useCart();
  const [live, setLive] = useState<Record<string, number | null>>({}); // live stock per variant (null = unlimited)
  const [note, setNote] = useState("");
  const [freshPrices, setFreshPrices] = useState<Record<string, number>>({});
  const adding = useRef(false);
  const first = p.variants.find((v) => v.id === initialVariantId) ?? p.variants.find((v) => v.inStock) ?? p.variants[0];
  const [vid, setVid] = useState(first?.id ?? "");
  const [added, setAdded] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const v = p.variants.find((x) => x.id === vid) ?? first;
  const storePrice = listingStorePrice(v);
  const cartLocation = storePrice ? { id: storePrice.locationId, name: storePrice.name } : undefined;
  const percent = usePrebook(market, cartLocation?.id, p.isGiftCard);
  const priceKey = `${v?.id ?? ""}:${cartLocation?.id ?? ""}`;
  const displayedPrice = freshPrices[priceKey] ?? storePrice?.amount ?? v?.price;
  const compareAt = listingCompareAt(v, displayedPrice, storePrice);
  const inCart = lines.find((line) => line.variantId === v?.id && line.pricingLocation?.id === cartLocation?.id)?.quantity ?? 0;
  const cap = priceKey in live ? live[priceKey] : storePrice ? null : v?.stockLeft ?? null;
  const full = inCart >= Math.min(99, cap ?? 99); // everything left is already in the cart
  const gone = !v?.inStock || cap === 0 || (!(priceKey in live) && storePrice?.soldOut);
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
          {displayedPrice != null && <div className="qv-price">{money(displayedPrice, p.currency)}{compareAt != null && <s title="Compare-at price">{money(compareAt, p.currency)}</s>}</div>}
          <p className="qv-desc">{p.description.slice(0, 220)}{p.description.length > 220 ? "…" : ""}</p>
          {p.variants.length > 1 && (
            <div className="qv-opts" role="radiogroup" aria-label="Choose an option">
              {p.variants.map((x) => <button type="button" key={x.id} role="radio" aria-checked={x.id === vid} className={x.id === vid ? "on" : ""} onClick={() => { setVid(x.id); setAdded(false); setNote(""); }}>{x.title}</button>)}
            </div>
          )}
          <div className="qv-actions">
            {!(gone && v) &&
            <button type="button" className="primary" disabled={full || displayedPrice == null} {...control(allowed("cart")?"add":"cart")} onClick={async () => {
              if (!v || displayedPrice == null || adding.current) return;
              adding.current = true;
              setNote("");
              try {
                const stock = await liveStock(market, v.id, inCart + 1, cartLocation?.id, lines);
                if (!stock && storePrice) {
                  setNote("Could not check availability at this location. Try again.");
                  return;
                }
                if (stock) {
                  setLive((current) => ({ ...current, [priceKey]: stock.available }));
                  if (!stock.ok) {
                    setNote(stock.available ? `Only ${stock.available} left, and ${inCart} already in your cart.` : "This item sold out.");
                    return;
                  }
                  const checkedPrice = stock.price;
                  if (checkedPrice != null && checkedPrice !== displayedPrice) {
                    setFreshPrices((current) => ({ ...current, [priceKey]: checkedPrice }));
                    setNote("The price changed. Review it before adding this item.");
                    return;
                  }
                }
              } catch (error) {
                setNote((error as Error).message);
                return;
              } finally {
                adding.current = false;
              }
              if (!await add({ variantId: v.id, title: v.title === "Default" ? p.title : `${p.title} — ${v.title}`, image: v.imageUrl ?? p.images[0]?.thumbUrl, pricingLocation: cartLocation })) return;
              setAdded(true);
              track("add_to_cart", { variant: v.id, qty: 1, data: { currency: p.currency, value: displayedPrice / 100, items: [{ item_id: v.id, item_name: p.title, price: displayedPrice / 100, quantity: 1 }] } });
            }}>{gone ? "Sold out" : full ? "All in your cart" : added ? "Added ✓" : percent ? "Prebook" : "Add to cart"}</button>}
            {note && <span className="error" role="alert">{note}</span>}
            <WishButton id={p.id} title={p.title} />
            {added && <Link href={`/${market}/cart`} className="qv-link">View cart</Link>}
          </div>
          {gone && v
            ? <Restock product={p} variant={v} market={market} locationId={cartLocation?.id} />
            : <Link href={listingHref(market, p, v)} className="variant-details">View Details</Link>}
        </div>
      </div>
    </div>
  );
}
