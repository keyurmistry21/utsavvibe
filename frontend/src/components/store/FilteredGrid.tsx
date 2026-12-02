"use client";

import { useMemo, useState } from "react";
import { fromPrice, type StoreProduct } from "@/lib/store";
import { money } from "@/lib/api";
import { ProductGrid } from "./ProductGrid";

/** Product grid with filters: size (variant options), price range, tag/category, availability, and sort. All in the browser. */
export function FilteredGrid({ market, products }: { market: string; products: StoreProduct[] }) {
  const [sizes, setSizes] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [inStock, setInStock] = useState(false);
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [sort, setSort] = useState("featured");
  const [open, setOpen] = useState(false);

  const currency = products[0]?.currency ?? "";
  const opts = useMemo(() => {
    const s = new Set<string>(), t = new Set<string>();
    products.forEach((p) => { p.tags.forEach((x) => t.add(x)); p.variants.forEach((v) => Object.values(v.options).forEach((o) => { if (o && o !== "Default Title") s.add(String(o)); })); });
    const by = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
    return { sizes: [...s].sort(by), tags: [...t].sort(by) };
  }, [products]);

  const lo = min ? Math.round(parseFloat(min) * 100) : null, hi = max ? Math.round(parseFloat(max) * 100) : null;
  const shown = useMemo(() => {
    const out = products.filter((p) => {
      const price = fromPrice(p);
      if (lo != null && Number.isFinite(lo) && (price == null || price < lo)) return false;
      if (hi != null && Number.isFinite(hi) && (price == null || price > hi)) return false;
      if (tags.length && !tags.some((x) => p.tags.includes(x))) return false;
      if (sizes.length && !p.variants.some((v) => Object.values(v.options).some((o) => sizes.includes(String(o))) || sizes.includes(v.title))) return false;
      if (inStock && !p.variants.some((v) => v.inStock)) return false;
      return true;
    });
    const price = (p: StoreProduct) => fromPrice(p) ?? Infinity;
    if (sort === "low") out.sort((a, b) => price(a) - price(b));
    else if (sort === "high") out.sort((a, b) => (fromPrice(b) ?? -1) - (fromPrice(a) ?? -1));
    else if (sort === "az") out.sort((a, b) => a.title.localeCompare(b.title));
    return out;
  }, [products, sizes, tags, inStock, lo, hi, sort]);

  const toggle = (set: React.Dispatch<React.SetStateAction<string[]>>, v: string) => set((a) => (a.includes(v) ? a.filter((x) => x !== v) : [...a, v]));
  const active = sizes.length + tags.length + (inStock ? 1 : 0) + (min ? 1 : 0) + (max ? 1 : 0);
  const clear = () => { setSizes([]); setTags([]); setInStock(false); setMin(""); setMax(""); };
  const hasFilters = opts.sizes.length > 0 || opts.tags.length > 0 || products.length > 1;
  if (!hasFilters) return <ProductGrid market={market} products={products} />;

  return (
    <>
      <div className="pf-bar">
        <button className="pf-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>Filters{active ? ` (${active})` : ""}</button>
        <span className="muted pf-count">{shown.length} of {products.length} products</span>
        <label className="pf-sort">Sort <select value={sort} onChange={(e) => setSort(e.target.value)}><option value="featured">Featured</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option><option value="az">Name: A to Z</option></select></label>
      </div>
      {open && (
        <div className="pf-panel">
          {opts.sizes.length > 0 && <fieldset><legend>Size</legend>{opts.sizes.map((s) => <button key={s} type="button" className={`pf-chip ${sizes.includes(s) ? "on" : ""}`} aria-pressed={sizes.includes(s)} onClick={() => toggle(setSizes, s)}>{s}</button>)}</fieldset>}
          {opts.tags.length > 0 && <fieldset><legend>Category</legend>{opts.tags.map((s) => <button key={s} type="button" className={`pf-chip ${tags.includes(s) ? "on" : ""}`} aria-pressed={tags.includes(s)} onClick={() => toggle(setTags, s)}>{s}</button>)}</fieldset>}
          <fieldset><legend>Price {currency && <span className="muted">({currency})</span>}</legend><input inputMode="decimal" placeholder="From" aria-label="Minimum price" value={min} onChange={(e) => setMin(e.target.value.replace(/[^\d.]/g, ""))} /> <span>–</span> <input inputMode="decimal" placeholder="To" aria-label="Maximum price" value={max} onChange={(e) => setMax(e.target.value.replace(/[^\d.]/g, ""))} /></fieldset>
          <fieldset><legend>Availability</legend><label className="pf-check"><input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} /> In stock only</label></fieldset>
          {active > 0 && <button type="button" className="pf-clear" onClick={clear}>Clear all</button>}
        </div>
      )}
      {shown.length ? <ProductGrid market={market} products={shown} /> : <div className="sf-empty"><h3>No products match</h3><p>Try removing a filter{currency ? ` (prices in ${money(100, currency).replace(/[\d.,\s]/g, "")})` : ""}.</p></div>}
    </>
  );
}
