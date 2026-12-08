"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { money } from "@/lib/api";
import type { StoreProduct } from "@/lib/store";
import { productVariantImage, variantForProductImage } from "@/lib/variantImages";
import { useCart } from "./cart";
import { ArrowRight } from "../Icons";
import { track } from "@/lib/track";
import { usePdpImage } from "./PdpImage";

/** Variant chips, big animated price, quantity and one Add to cart button that flies the product to the cart icon. */
export function AddToCart({ product, market, initialVariantId, scanned }: { product: StoreProduct; market: string; initialVariantId?: string; scanned?: boolean }) {
  const { add, lines } = useCart();
  const { url: imageUrl, galleryUrl, set: showImage } = usePdpImage();
  const searchParams = useSearchParams();
  const multi = product.variants.length > 1;
  const start = product.variants.find((v) => v.id === initialVariantId) ?? product.variants[0];
  const variantId = searchParams.get("variant");
  const v = product.variants.find((option) => option.id === variantId) ?? start;
  const shownVariantId = useRef(start?.id);
  const [qty, setQty] = useState(1);
  const [done, setDone] = useState(false);
  const [gone, setGone] = useState<Record<string, number | null>>({}); // live stock per variant from the server (null = unlimited)
  const btn = useRef<HTMLButtonElement>(null);

  const selectVariant = useCallback((id: string) => {
    setQty(1);
    setDone(false);

    const url = new URL(window.location.href);
    const linked = url.searchParams.getAll("variant");
    if (linked.length === 1 && linked[0] === id) return;
    url.searchParams.set("variant", id);
    url.searchParams.delete("scanned");
    window.history.replaceState(null, "", url);
  }, []);

  // A gallery thumbnail can select its variant when the image identifies one uniquely.
  useEffect(() => {
    if (!galleryUrl) return;
    const hit = variantForProductImage(product, galleryUrl);
    if (hit) selectVariant(hit.id);
  }, [galleryUrl, product, selectVariant]);

  useEffect(() => {
    if (!v || v.id === shownVariantId.current) return;
    shownVariantId.current = v.id;
    setQty(1);
    setDone(false);
    if (galleryUrl && variantForProductImage(product, galleryUrl)?.id === v.id) return;
    const nextImage = productVariantImage(product, v)?.url ?? product.images[0]?.url ?? null;
    if (nextImage !== imageUrl) showImage(nextImage);
  }, [v, product, galleryUrl, imageUrl, showImage]);
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(false), 2600); return () => clearTimeout(t); }, [done]);
  // the page can be a few seconds old: ask the server for the live stock now, then every 30 s while the tab is open
  const vid = v?.id;
  useEffect(() => {
    if (!vid) return;
    let live = true;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/store/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ marketCode: market.toUpperCase(), items: [{ variantId: vid, quantity: 1 }] }) });
        if (!r.ok || !live) return;
        const d = (await r.json()) as { stock?: { variantId: string; ok: boolean; available: number | null }[] };
        const st = d.stock?.[0];
        if (st && live) setGone((g) => ({ ...g, [vid]: st.available }));
      } catch { /* offline: keep what the page says */ }
    };
    void check();
    const t = setInterval(check, 30_000);
    return () => { live = false; clearInterval(t); };
  }, [vid, market]);
  if (!v) return null;
  const liveOut = gone[v.id] === 0; // bought by someone else since this page was loaded

  const packaging = v.packaging;
  const dimensions = packaging && packaging.lengthIn != null && packaging.widthIn != null && packaging.heightIn != null
    ? [packaging.lengthIn, packaging.widthIn, packaging.heightIn].join(" × ")
    : null;
  const packageWeight = packaging?.weightG == null ? null : packaging.weightG / 1000;

  const inCart = lines.find((l) => l.variantId === v.id)?.quantity ?? 0;
  const cap = v.id in gone ? gone[v.id] : v.stockLeft ?? null; // units that exist (null = unlimited)
  const room = cap == null ? 99 : Math.max(0, cap - inCart); // units still addable on top of what is already in the cart
  const full = cap != null && room <= 0 && cap > 0; // everything left is already in this cart
  const max = Math.max(1, Math.min(99, room));
  const can = v.inStock && !liveOut && !full && v.price != null;
  const pick = (option: StoreProduct["variants"][number]) => {
    selectVariant(option.id);
    showImage(productVariantImage(product, option)?.url ?? product.images[0]?.url ?? null);
  };

  // a small orange dot flies from the button to the cart icon in the header
  const fly = () => {
    const from = btn.current?.getBoundingClientRect(), to = document.querySelector(".sf-cart")?.getBoundingClientRect();
    if (!from || !to || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const dot = document.createElement("span");
    dot.className = "pdx-fly";
    dot.style.cssText = `left:${from.left + from.width / 2 - 11}px;top:${from.top + from.height / 2 - 11}px`;
    document.body.appendChild(dot);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2), dy = to.top + to.height / 2 - (from.top + from.height / 2);
    dot.animate([{ transform: "translate(0,0) scale(1)", opacity: 1 }, { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 90}px) scale(.9)`, opacity: 1, offset: 0.5 }, { transform: `translate(${dx}px,${dy}px) scale(.3)`, opacity: .4 }], { duration: 750, easing: "cubic-bezier(.5,0,.3,1)" }).onfinish = () => {
      dot.remove();
      document.querySelector(".sf-cart")?.animate([{ transform: "scale(1)" }, { transform: "scale(1.3) rotate(-8deg)" }, { transform: "scale(1)" }], { duration: 380 });
    };
  };

  const addIt = async () => {
    if (!can) return;
    // last look at the live stock before it goes in the cart
    try {
      const r = await fetch("/api/store/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ marketCode: market.toUpperCase(), items: [{ variantId: v.id, quantity: inCart + qty }] }) });
      if (r.ok) {
        const st = ((await r.json()) as { stock?: { ok: boolean; available: number | null }[] }).stock?.[0];
        if (st) setGone((g) => ({ ...g, [v.id]: st.available }));
        if (st && !st.ok) { setQty(Math.max(1, (st.available ?? 0) - inCart)); return; }
      }
    } catch { /* offline: add anyway, the cart and checkout check again */ }
    add({ variantId: v.id, title: v.title === "Default" ? product.title : `${product.title} — ${v.title}`, image: v.imageUrl ?? product.images[0]?.thumbUrl }, qty);
    track("add_to_cart", { data: { currency: product.currency, value: ((v.price ?? 0) * qty) / 100, items: [{ item_id: v.id, item_name: product.title, price: (v.price ?? 0) / 100, quantity: qty }] } });
    setDone(true);
    setQty((q) => Math.max(1, Math.min(q, room - q))); // what is left to add now
    fly();
  };
  const label = !v.inStock || liveOut ? "Sold out" : full ? `All ${cap} already in your cart` : done ? "Added to cart ✓" : v.price != null ? `Add to cart · ${money(v.price * qty, product.currency)}` : "Unavailable";

  return (
    <div className="pdx-buy">
      <div className="pdx-pricebar">
        <b key={v.id + qty} className="pdx-price">{v.price != null ? money(v.price, product.currency) : "—"}</b>
        {v.inStock && !liveOut
          ? <span className={`pdx-stock ${v.stockLeft != null && v.stockLeft <= 5 ? "low" : ""}`}><i />{v.stockLeft != null && v.stockLeft <= 5 ? `Only ${v.stockLeft} left` : "In stock"}</span>
          : <span className="pdx-stock out"><i />Sold out</span>}
      </div>

      {multi && (
        <div className="pdx-opts" role="radiogroup" aria-label="Choose an option">
          {product.variants.map((o) => (
            <button key={o.id} role="radio" aria-checked={o.id === v.id} className={`pdx-chip ${o.id === v.id ? "on" : ""} ${!o.inStock ? "gone" : ""}`} onClick={() => pick(o)}>
              {o.imageUrl && <img src={o.imageUrl} alt="" width={28} height={28} />}
              <span>{o.title}</span>
              {scanned && searchParams.get("scanned") === "1" && initialVariantId === o.id && <em>Scanned</em>}
            </button>
          ))}
        </div>
      )}

      <div className="pdx-actions">
        <div className="pdx-qty" aria-label="Quantity">
          <button onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1} aria-label="One less">−</button>
          <output key={qty}>{qty}</output>
          <button onClick={() => setQty((q) => Math.min(max, q + 1))} disabled={qty >= max || full} aria-label="One more">+</button>
        </div>
        <button ref={btn} className={`pdx-add ${done ? "done" : ""}`} disabled={!can} onClick={addIt}><span>{label}</span></button>
      </div>
      {done && <Link className="pdx-viewcart" href={`/${market}/cart`}>View cart<ArrowRight /></Link>}

      {(dimensions || packageWeight != null) && (
        <section className="pdx-packaging" aria-label="Packaging information" aria-live="polite">
          <h2>Packaging information</h2>
          {dimensions && <p><strong>{dimensions} inches</strong><small>Length × Width × Height</small></p>}
          {packageWeight != null && <p>Package weight: <strong>{packageWeight} kg</strong></p>}
        </section>
      )}

      {/* phones: the button follows you down the page */}
      <div className="pdx-sticky" aria-hidden={!can}>
        <div><small>{multi ? v.title : product.title}</small><b>{v.price != null ? money(v.price * qty, product.currency) : ""}</b></div>
        <button className={`pdx-add ${done ? "done" : ""}`} disabled={!can} onClick={addIt}><span>{!v.inStock || liveOut ? "Sold out" : full ? "In your cart" : done ? "Added ✓" : "Add to cart"}</span></button>
      </div>
    </div>
  );
}
