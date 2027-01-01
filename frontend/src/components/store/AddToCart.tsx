"use client";
import { useAccess } from "./Access";

import { usePrebook } from "./usePrebook";
import { Restock } from "./Restock";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { money } from "@/lib/api";
import type { StoreProduct } from "@/lib/store";
import { listingCompareAt, listingStorePrice, priceSavingsLabel } from "@/lib/productListings";
import { productVariantImage, variantForProductImage } from "@/lib/variantImages";
import { useCart } from "./cart";
import { ArrowRight } from "../Icons";
import { track } from "@/lib/track";
import { usePdpImage } from "./PdpImage";
import { LocationPriceOptions } from "./LocationPriceOptions";
import { liveStock } from "@/lib/liveStock";
import { colourKey, colourSwatch } from "@/lib/colourSwatch";

/** Variant chips, big animated price, quantity and one Add to cart button that flies the product to the cart icon. */
export function AddToCart({ product, market, initialVariantId, scanned }: { product: StoreProduct; market: string; initialVariantId?: string; scanned?: boolean }) {
  const {control,allowed} = useAccess();
  const { add, lines } = useCart();
  const { url: imageUrl, galleryUrl, set: showImage } = usePdpImage();
  const searchParams = useSearchParams();
  const multi = product.variants.length > 1;
  // option values every variant shares (all "18 inch") say nothing on a chip, so only the differing ones are shown
  const sharedKeys = Object.keys(product.variants[0]?.options ?? {}).filter((key) => product.variants.every((option) => option.options?.[key] === product.variants[0].options[key]));
  const chipLabel = (option: StoreProduct["variants"][number]) => {
    const parts = Object.entries(option.options ?? {}).filter(([key]) => !sharedKeys.includes(key)).map(([, value]) => value).filter(Boolean);
    return parts.length ? parts.join(" / ") : option.title;
  };
  // colour dots when colour is the only thing the variants differ in
  const optionKeys = Object.keys(product.variants[0]?.options ?? {});
  const ck = colourKey(optionKeys);
  const dots = !!ck && optionKeys.every((key) => key === ck || sharedKeys.includes(key)) && product.variants.every((option) => !!option.options?.[ck]);
  const start = product.variants.find((v) => v.id === initialVariantId) ?? product.variants[0];
  const variantId = searchParams.get("variant");
  const v = product.variants.find((option) => option.id === variantId) ?? start;
  const shownVariantId = useRef(start?.id);
  const [locationId, setLocationId] = useState<string>();
  const [qty, setQty] = useState(1);
  const [done, setDone] = useState(false);
  const [notice, setNotice] = useState("");
  const [freshPrices, setFreshPrices] = useState<Record<string, number>>({});
  const adding = useRef(false);
  const [gone, setGone] = useState<Record<string, number | null>>({}); // live stock per variant from the server (null = unlimited)
  const btn = useRef<HTMLButtonElement>(null);

  const selectVariant = useCallback((id: string) => {
    setQty(1);
    setDone(false);
    setNotice("");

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
  const storePrices = v?.inStorePrices;
  const preferred = listingStorePrice(v, locationId);
  const selectedStore = !locationId && preferred?.soldOut && storePrices?.every(store => store.usesMarketPrice)
    ? storePrices.find(store => !store.soldOut) ?? preferred
    : preferred;
  const selectedLocationId = selectedStore?.locationId;
  const cartLocation = selectedStore ? { id: selectedStore.locationId, name: selectedStore.name } : undefined;
  const percent = usePrebook(market, selectedLocationId, product.isGiftCard);
  const priceKey = `${vid ?? ""}:${selectedLocationId ?? ""}`;
  useEffect(() => {
    if (!vid) return;
    let live = true;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const stock = await liveStock(market, vid, 1, selectedLocationId, lines);
        if (stock && live) setGone((current) => ({ ...current, [priceKey]: stock.available }));
      } catch { /* offline: keep what the page says */ }
    };
    void check();
    const t = setInterval(check, 30_000);
    return () => { live = false; clearInterval(t); };
  }, [vid, market, selectedLocationId, priceKey, lines]);
  if (!v) return null;
  const liveOut = priceKey in gone ? gone[priceKey] === 0 : !!selectedStore?.soldOut;
  const soldOut = !v.inStock || liveOut;
  const restock = <Restock product={product} variant={v} market={market} locationId={selectedLocationId} className="pdx-add" />;
  const displayedPrice = freshPrices[priceKey] ?? selectedStore?.amount ?? v.price;
  const compareAt = listingCompareAt(v, displayedPrice, selectedStore);
  const savings = priceSavingsLabel(displayedPrice, compareAt);
  const packaging = v.packaging;
  const dimensions = packaging && packaging.lengthIn != null && packaging.widthIn != null && packaging.heightIn != null
    ? [packaging.lengthIn, packaging.widthIn, packaging.heightIn].join(" × ")
    : null;
  const packageWeight = packaging?.weightG == null ? null : packaging.weightG / 1000;

  const inCart = lines.find((line) => line.variantId === v.id && line.pricingLocation?.id === selectedLocationId)?.quantity ?? 0;
  const cap = priceKey in gone ? gone[priceKey] : selectedStore ? null : v.stockLeft ?? null; // units that exist (null = unlimited)
  const room = Math.max(0, Math.min(99, cap ?? 99) - inCart); // units still addable on top of what is already in the cart
  const full = !liveOut && room === 0; // everything left is already in this cart
  const max = selectedStore && !(priceKey in gone) ? 1 : Math.max(1, Math.min(99, room));
  const can = v.inStock && !liveOut && !full && displayedPrice != null;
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
    if (!can || adding.current || displayedPrice == null) return;
    adding.current = true;
    setNotice("");
    try {
      const stock = await liveStock(market, v.id, inCart + qty, selectedLocationId, lines);
      if (!stock && selectedStore) {
        setNotice("Could not check availability at this location. Try again.");
        return;
      }
      if (stock) {
        setGone((current) => ({ ...current, [priceKey]: stock.available }));
        if (!stock.ok) {
          setQty(Math.max(1, (stock.available ?? 0) - inCart));
          setNotice(selectedStore ? `Only ${stock.available ?? 0} available at ${selectedStore.name}.` : "Stock changed. Check your quantity and try again.");
          return;
        }
        const checkedPrice = stock.price;
        if (checkedPrice != null && checkedPrice !== displayedPrice) {
          setFreshPrices((current) => ({ ...current, [priceKey]: checkedPrice }));
          setNotice("The price changed. Review it before adding this item.");
          return;
        }
      }
    } catch (error) {
      setNotice((error as Error).message);
      return;
    } finally {
      adding.current = false;
    }
    if (!await add({ variantId: v.id, title: v.title === "Default" ? product.title : `${product.title} — ${v.title}`, image: v.imageUrl ?? product.images[0]?.thumbUrl, pricingLocation: cartLocation }, qty)) return;
    track("add_to_cart", { variant: v.id, qty, data: { currency: product.currency, value: (displayedPrice * qty) / 100, items: [{ item_id: v.id, item_name: product.title, price: displayedPrice / 100, quantity: qty }] } });
    setDone(true);
    setQty((q) => Math.max(1, Math.min(q, room - q))); // what is left to add now
    fly();
  };
  const label = !v.inStock || liveOut ? "Sold out" : full ? "Limit reached in your cart" : done ? "Added to cart ✓" : displayedPrice != null ? percent ? `Prebook · Pay ${percent}% now` : `Add to cart · ${money(displayedPrice * qty, product.currency)}` : "Unavailable";

  return (
    <div className="pdx-buy">
      <div className="pdx-pricebar">
        <div className="pdx-price-values" aria-live="polite">
          <b key={`${v.id}:${selectedStore?.locationId ?? ""}`} className="pdx-price">
            {displayedPrice != null ? money(displayedPrice, product.currency) : "—"}
          </b>
          {compareAt != null && <s className="compare-price" title="Compare-at price">{money(compareAt, product.currency)}</s>}
          {savings && <span className="price-savings">{savings}</span>}
        </div>
        {v.inStock && !liveOut
          ? <span className={`pdx-stock ${cap != null && cap <= 5 ? "low" : ""}`}><i />{cap != null && cap <= 5 ? `Only ${cap} left` : "In stock"}</span>
          : <span className="pdx-stock out"><i />Sold out</span>}
      </div>

      {multi && dots && ck && (
        <div className="pdx-colour">
          <div className="pdx-colour-name">Colour: <b>{v.options[ck]}</b>{!v.inStock && <span> · sold out</span>}</div>
          <div className="pdx-dots" role="radiogroup" aria-label="Choose a colour">
            {product.variants.map((o) => {
              const shade = colourSwatch(o.options[ck]);
              const name = `${o.options[ck]}${o.inStock ? "" : " (sold out)"}`;
              return (
                <button key={o.id} type="button" role="radio" aria-checked={o.id === v.id} aria-label={name} title={name}
                  className={`pdx-dot ${o.id === v.id ? "on" : ""} ${!o.inStock ? "gone" : ""}`} onClick={() => pick(o)}
                  style={{ background: shade ?? (o.imageUrl ? `center / cover no-repeat url("${o.imageUrl}")` : "#e9ded3") }}>
                  {scanned && searchParams.get("scanned") === "1" && initialVariantId === o.id && <em>Scanned</em>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {multi && !dots && (
        <div className="pdx-opts" role="radiogroup" aria-label="Choose an option">
          {product.variants.map((o) => (
            <button key={o.id} role="radio" aria-checked={o.id === v.id} className={`pdx-chip ${o.id === v.id ? "on" : ""} ${!o.inStock ? "gone" : ""}`} onClick={() => pick(o)} aria-label={o.title}>
              {o.imageUrl && <img src={o.imageUrl} alt="" width={28} height={28} />}
              <span>{chipLabel(o)}</span>
              {scanned && searchParams.get("scanned") === "1" && initialVariantId === o.id && <em>Scanned</em>}
            </button>
          ))}
        </div>
      )}

      {!!storePrices?.length && (
        <LocationPriceOptions locations={storePrices.map(store => {
          const key = v.id + ":" + store.locationId;
          return { ...store, soldOut: !v.inStock || (key in gone ? gone[key] === 0 : store.soldOut) };
        })} selectedId={selectedStore?.locationId ?? ""}
          onChange={(id) => { setLocationId(id); setQty(1); setDone(false); setNotice(""); }} />
      )}

      {notice && <div className="error" role="alert">{notice}</div>}
      <div className="pdx-actions">
        {soldOut ? restock : <>
        <div className="pdx-qty" aria-label="Quantity">
          <button onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1} aria-label="One less">−</button>
          <output key={qty}>{qty}</output>
          <button onClick={() => setQty((q) => Math.min(max, q + 1))} disabled={qty >= max || full} aria-label="One more">+</button>
        </div>
        <button ref={btn} className={`pdx-add ${done ? "done" : ""}`} disabled={!can} onClick={addIt} {...control(allowed("cart")?"add":"cart")}><span>{label}</span></button></>}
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
      <div className="pdx-sticky" aria-hidden={!can && !soldOut}>
        <div><small>{multi ? v.title : product.title}</small><b>{displayedPrice != null ? money(displayedPrice * qty, product.currency) : ""}</b></div>
        {soldOut ? restock : <button className={`pdx-add ${done ? "done" : ""}`} disabled={!can} onClick={addIt} {...control(allowed("cart")?"add":"cart")}><span>{!v.inStock || liveOut ? "Sold out" : full ? "In your cart" : done ? "Added ✓" : percent ? "Prebook" : "Add to cart"}</span></button>}
      </div>
    </div>
  );
}
