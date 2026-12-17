"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { StoreProduct, StoreVariant } from "@/lib/store";
import { productVariantImage, variantForProductImage } from "@/lib/variantImages";
import { usePdpImage } from "./PdpImage";

type Pick = { variantId: string; imageUrl: string | null };

const realVariants = (p: StoreProduct) => p.variants.filter((v) => !/^default( title)?$/i.test(v.title.trim()));
const imageFor = (p: StoreProduct, v?: StoreVariant) => (v ? productVariantImage(p, v)?.url : undefined) ?? p.images[0]?.url ?? null;
const startPick = (p: StoreProduct, variantId?: string): Pick => {
  const v = p.variants.find((x) => x.id === variantId) ?? p.variants.find((x) => x.inStock) ?? p.variants[0];
  return { variantId: v?.id ?? "", imageUrl: imageFor(p, v) };
};

const comparable = (rows: StoreProduct[], self: string) => rows.filter((p) => p.id !== self && p.images.length > 0);

/** Product page banner ("Not sure which one?") that opens a full-screen, image-only side-by-side view. */
export function CompareProducts({ product, market, initialVariantId }: { product: StoreProduct; market: string; initialVariantId?: string }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<StoreProduct[] | null>(null);
  const [failed, setFailed] = useState(false);
  const shownImage = usePdpImage().url; // follows the variant picked on the page

  // loaded once the page is idle: gives the banner its second photo and the picker its products
  useEffect(() => {
    const ctl = new AbortController();
    const load = () => fetch(`/api/store/markets/${encodeURIComponent(market.toUpperCase())}/products`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() as Promise<StoreProduct[]> : Promise.reject(new Error(String(r.status)))))
      .then((rows) => setList(rows.map((p) => ({ ...p, images: p.images ?? [], variants: p.variants ?? [], tags: p.tags ?? [] }))))
      .catch((e) => { if ((e as Error).name !== "AbortError") setFailed(true); });
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (id: number) => void };
    const id = w.requestIdleCallback ? w.requestIdleCallback(load) : window.setTimeout(load, 600);
    return () => { ctl.abort(); if (w.cancelIdleCallback) w.cancelIdleCallback(id); else clearTimeout(id); };
  }, [market]);

  const others = list ? comparable(list, product.id) : null;
  if (others && !others.length) return null; // nothing to compare with
  const mine = shownImage || imageFor(product, product.variants.find((v) => v.id === initialVariantId));
  const theirs = others?.[0]?.images[0];

  return (
    <>
      <button type="button" className="pdp-cmp-banner" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span className="pdp-cmp-pics" aria-hidden>
          {mine ? <img className="a" src={mine} alt="" width={54} height={68} /> : <span className="a" />}
          {theirs ? <img className="b" src={theirs.thumbUrl || theirs.url} alt="" width={54} height={68} /> : <span className="b q">?</span>}
          <span className="vs">VS</span>
        </span>
        <span className="pdp-cmp-copy">
          <b>Not sure which one?</b>
          <span>See it side by side with any other product.</span>
        </span>
        <span className="pdp-cmp-go">Compare now
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </span>
      </button>
      {open && <CompareView product={product} list={list} failed={failed} initialVariantId={initialVariantId} onClose={() => setOpen(false)} />}
    </>
  );
}

function CompareView({ product, list, failed, initialVariantId, onClose }: { product: StoreProduct; list: StoreProduct[] | null; failed: boolean; initialVariantId?: string; onClose: () => void }) {
  const [left, setLeft] = useState<Pick>(() => startPick(product, initialVariantId));
  const [other, setOther] = useState<StoreProduct | null>(null);
  const [right, setRight] = useState<Pick>({ variantId: "", imageUrl: null });
  const [choosing, setChoosing] = useState(true);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  // the Escape handler reads the latest state without re-binding
  const choosingRef = useRef(choosing); choosingRef.current = choosing;
  const otherRef = useRef(other); otherRef.current = other;

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (choosingRef.current && otherRef.current) setChoosing(false); else onClose();
    };
    document.addEventListener("keydown", key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = overflow; prev?.focus(); };
  }, [onClose]);

  useEffect(() => { if (choosing) search.current?.focus({ preventScroll: true }); }, [choosing]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return comparable(list ?? [], product.id).filter((p) => (!t || p.title.toLowerCase().includes(t) || p.tags.some((x) => x.toLowerCase().includes(t))));
  }, [list, q, product.id]);

  const choose = (p: StoreProduct) => { setOther(p); setRight(startPick(p)); setChoosing(false); };

  return createPortal(
    <div className="cmp" role="dialog" aria-modal="true" aria-label="Compare products" tabIndex={-1} ref={box}>
      <header className="cmp-top">
        <div className="cmp-heading">
          <b>Compare</b>
          <span>See two products side by side</span>
        </div>
        <button type="button" className="cmp-x" onClick={onClose} aria-label="Close compare">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </header>
      <div className="cmp-panes">
        <Pane product={product} pick={left} onPick={setLeft} tag="This product" />
        <span className="cmp-vs" aria-hidden>VS</span>
        {other && !choosing
          ? <Pane product={other} pick={right} onPick={setRight} tag="Comparing with" onChange={() => { setQ(""); setChoosing(true); }} />
          : (
            <section className="cmp-pane cmp-chooser" aria-label="Choose a product to compare">
              <div className="cmp-chooser-head">
                <div>
                  <span className="cmp-tag">Compare with</span>
                  <h2>Pick a product</h2>
                </div>
                {other && <button type="button" className="cmp-link" onClick={() => setChoosing(false)}>Cancel</button>}
              </div>
              <label className="cmp-search searchbox">
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
                <input ref={search} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" aria-label="Search products" />
              </label>
              <div className="cmp-grid">
                {failed ? <p className="cmp-empty">Could not load products. Close and try again.</p>
                  : !list ? Array.from({ length: 6 }, (_, n) => <span key={n} className="cmp-card cmp-skel" aria-hidden />)
                  : !shown.length ? <p className="cmp-empty">{q ? `No products match "${q}".` : "No other products to compare yet."}</p>
                  : shown.map((p, n) => (
                    <button type="button" key={p.id} className={"cmp-card" + (other?.id === p.id ? " on" : "")} onClick={() => choose(p)} style={{ animationDelay: `${Math.min(n, 12) * 30}ms` }}>
                      <img src={p.images[0].thumbUrl || p.images[0].url} alt="" loading="lazy" width={200} height={200} />
                      <span>{p.title}</span>
                    </button>
                  ))}
              </div>
            </section>
          )}
      </div>
    </div>,
    // inside the storefront root so the theme colours and fonts apply
    document.querySelector(".store.sf") ?? document.body,
  );
}

function Pane({ product: p, pick, onPick, tag, onChange }: { product: StoreProduct; pick: Pick; onPick: (p: Pick) => void; tag: string; onChange?: () => void }) {
  const variants = realVariants(p);
  const v = p.variants.find((x) => x.id === pick.variantId);
  const url = pick.imageUrl;
  const alt = p.images.find((i) => i.url === url)?.alt || (v && variants.length ? `${p.title}, ${v.title}` : p.title);
  return (
    <section className="cmp-pane" aria-label={`${tag}: ${p.title}`}>
      <div className="cmp-pane-head">
        <div className="cmp-title">
          <span className="cmp-tag">{tag}</span>
          <h2>{p.title}</h2>
        </div>
        {onChange && <button type="button" className="cmp-link" onClick={onChange}>Change product</button>}
      </div>
      <div className="cmp-stage">
        {url ? <img key={url} src={url} alt={alt} draggable={false} /> : <div className="cmp-noimg">No image</div>}
      </div>
      {p.images.length > 1 && (
        <div className="cmp-thumbs" role="radiogroup" aria-label={`${p.title} photos`}>
          {p.images.map((img, n) => {
            // a photo that belongs to a variant picks that variant (no text labels, the photo is the choice)
            const owner = variants.length > 1 ? variantForProductImage(p, img.url) : undefined;
            const name = owner?.title ?? `Image ${n + 1}`;
            return (
              <button type="button" key={img.url} role="radio" aria-checked={img.url === url} className={img.url === url ? "on" : ""} title={owner?.title}
                onClick={() => onPick({ variantId: owner?.id ?? pick.variantId, imageUrl: img.url })} aria-label={`${p.title}: ${name}`}>
                <img src={img.thumbUrl || img.url} alt="" width={56} height={56} loading="lazy" />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
