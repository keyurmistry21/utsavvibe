"use client";

import { useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useCan } from "@/lib/perms";
import { productFilterNames, type ProductFilterSetting } from "@/lib/productFilters";
import {
  initialCardChoices, productColumnChoices, productListingLoadingModes,
  type ProductListingLoadingMode, type ProductListingSettings,
} from "@/lib/productListingSettings";
import type { ProductDetailSettings } from "@/lib/store";
import { toast } from "@/lib/toast";
import { useApi } from "./hooks";
import { Switch } from "./Switch";
import { useDirty, useUnsavedGuard } from "./unsaved";

const base = "/online-store/preferences";
type All = { filters: ProductFilterSetting[]; listing: ProductListingSettings; detail: ProductDetailSettings };
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function Block({ id, n, title, note, preview, children }: { id: string; n: number; title: string; note: string; preview: ReactNode; children: ReactNode }) {
  return (
    <section className="card sa-block" id={id}>
      <header>
        <span className="sa-n">{n}</span>
        <div><h3>{title}</h3><p>{note}</p></div>
      </header>
      <div className="sa-prev" aria-label={`${title} preview`}><span className="sa-prev-tag">Preview</span>{preview}</div>
      <div className="sa-fields">{children}</div>
    </section>
  );
}

const Skel = ({ n }: { n: number }) => <>{Array.from({ length: n }, (_, i) => <div key={i} className="pp-card"><div className="pp-img" /><i /><i className="s" /></div>)}</>;

function Editor({ initial, canManage }: { initial: All; canManage: boolean }) {
  const [all, setAll] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const { dirty, markSaved, saved } = useDirty(all);
  const off = !canManage || saving;
  const { filters, listing, detail } = all;
  const setFilters = (f: ProductFilterSetting[]) => setAll((a) => ({ ...a, filters: f }));
  const setListing = (p: Partial<ProductListingSettings>) => setAll((a) => ({ ...a, listing: { ...a.listing, ...p } }));
  const setRecent = (p: Partial<ProductDetailSettings["recentlyViewed"]>) => setAll((a) => ({ ...a, detail: { ...a.detail, recentlyViewed: { ...a.detail.recentlyViewed, ...p } } }));

  function move(i: number, d: -1 | 1) {
    const t = i + d;
    if (i === 0 || t < 1 || t >= filters.length) return;
    const next = [...filters];
    [next[i], next[t]] = [next[t], next[i]];
    setFilters(next);
  }

  async function save() {
    if (!canManage || pending.current) return false;
    if (!dirty) return true;
    pending.current = true;
    setSaving(true);
    setError("");
    const was = saved<All>() ?? initial;
    try {
      const [f, l, d] = await Promise.all([
        sameJson(all.filters, was.filters) ? all.filters : api<ProductFilterSetting[]>(`${base}/product-filters`, { method: "PUT", json: all.filters }),
        sameJson(all.listing, was.listing) ? all.listing : api<ProductListingSettings>(`${base}/product-listing`, { method: "PUT", json: all.listing }),
        sameJson(all.detail, was.detail) ? all.detail : api<ProductDetailSettings>(`${base}/product-detail`, { method: "PUT", json: all.detail }),
      ]);
      const result = { filters: f, listing: l, detail: d };
      setAll(result);
      markSaved(result);
      toast.success("Product page settings saved");
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  const { guard } = useUnsavedGuard(canManage && dirty, save);
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const shown = filters.filter((f) => f.visible);
  const modeNote = listing.loadingMode === "button" ? "Load more" : listing.loadingMode === "scroll" ? "Loads as you scroll" : "Loads as you scroll, or tap Load more";
  const cards = Math.min(listing.initialCards, 12);
  const rv = detail.recentlyViewed;

  return (
    <form className="sa pp" onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
      {guard}
      <div className="sa-hero-card pp-hero">
        <div>
          <h3>Product pages</h3>
          <p>How shoppers filter products, how product cards look in a collection, and what the product page shows. One page, one Save. Applies to every market.</p>
        </div>
        <nav className="sa-pills" aria-label="Jump to a block">
          {[["pp-filters", "Filters"], ["pp-listing", "Listing cards"], ["pp-detail", "Product page"]].map(([id, label]) => <button key={id} type="button" onClick={() => jump(id)}>{label}</button>)}
        </nav>
      </div>

      <Block id="pp-filters" n={1} title="Filters" note="Which filters appear on collection pages, and in what order. Same order in the desktop sidebar and the mobile drawer."
        preview={
          <div className="pp-side">
            <b>Filter</b>
            {shown.length ? shown.map((f) => <div key={f.id} className="pp-filter"><span>{productFilterNames[f.id]}</span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8l5 5 5-5" /></svg></div>) : <span className="muted">No filters shown</span>}
          </div>
        }>
        <ul className="pp-rows">
          {filters.map(({ id, visible }, i) => {
            const label = productFilterNames[id];
            return (
              <li key={id} className={visible ? "" : "off"}>
                <span className="pp-no">{i + 1}</span>
                <strong>{label}</strong>
                <span className="pp-acts">
                  <button type="button" aria-label={`Move ${label} up`} title="Move up" disabled={off || i <= 1} onClick={() => move(i, -1)}>↑</button>
                  <button type="button" aria-label={`Move ${label} down`} title="Move down" disabled={off || i === 0 || i === filters.length - 1} onClick={() => move(i, 1)}>↓</button>
                  <Switch label={`Show ${label} filter`} checked={visible} disabled={off} onChange={(checked) => setFilters(filters.map((f) => f.id === id ? { ...f, visible: checked } : f))} />
                </span>
              </li>
            );
          })}
        </ul>
      </Block>

      <Block id="pp-listing" n={2} title="Listing cards" note="The product grid on collection and search pages. Fewer columns are used on smaller screens."
        preview={
          <>
            <div className="pp-grid" style={{ gridTemplateColumns: `repeat(${Math.min(listing.columns, 6)}, minmax(0, 1fr))` }}><Skel n={cards} /></div>
            <div className="pp-more">
              {listing.loadingMode !== "scroll" && <span className="pp-btn">Load more</span>}
              {listing.loadingMode !== "button" && <span className="pp-scroll">⇣ {listing.loadingMode === "scroll" ? modeNote : "or keep scrolling"}</span>}
            </div>
          </>
        }>
        <div className="pf-grid2">
          <label className="field">Desktop columns
            <select value={listing.columns} disabled={off} onChange={(e) => setListing({ columns: Number(e.currentTarget.value) })}>
              {productColumnChoices.map((c) => <option key={c} value={c}>{c} columns</option>)}
            </select>
          </label>
          <label className="field">Cards shown initially
            <select value={listing.initialCards} disabled={off} onChange={(e) => setListing({ initialCards: Number(e.currentTarget.value) })}>
              {initialCardChoices.map((c) => <option key={c} value={c}>{c} cards</option>)}
            </select>
          </label>
        </div>
        <label className="field">How to load more cards
          <select value={listing.loadingMode} disabled={off} onChange={(e) => setListing({ loadingMode: e.currentTarget.value as ProductListingLoadingMode })}>
            {Object.entries(productListingLoadingModes).map(([m, l]) => <option key={m} value={m}>{l}</option>)}
          </select>
        </label>
        <p className="muted">Each batch adds up to the number of cards above. The preview shows at most 12.</p>
      </Block>

      <Block id="pp-detail" n={3} title="Product page" note="What sits below the reviews on a product page."
        preview={
          <div className="pp-pdp">
            <div className="pp-pdp-top"><div className="pp-img big" /><div><i className="w" /><i className="s" /><i /><span className="pp-btn">Add to cart</span></div></div>
            {detail.showRecentlyViewed ? (
              <>
                <b className="pp-rv">Recently viewed</b>
                <div className="pp-grid" style={{ gridTemplateColumns: `repeat(${Math.min(rv.columns, 6)}, minmax(0, 1fr))` }}><Skel n={Math.min(rv.initialCards, 12)} /></div>
              </>
            ) : <p className="muted pp-rv-off">Recently viewed products are hidden.</p>}
          </div>
        }>
        <div className="toggleline">
          <Switch checked={detail.showRecentlyViewed} disabled={off} label="Show Recently Viewed Products" onChange={(showRecentlyViewed) => setAll((a) => ({ ...a, detail: { ...a.detail, showRecentlyViewed } }))} />
          <span>Show Recently Viewed Products <small className="muted">(products this shopper opened on this browser)</small></span>
        </div>
        <div className="pf-grid2">
          <label className="field">Desktop columns
            <select value={rv.columns} disabled={off || !detail.showRecentlyViewed} onChange={(e) => setRecent({ columns: Number(e.currentTarget.value) })}>
              {productColumnChoices.map((c) => <option key={c} value={c}>{c} columns</option>)}
            </select>
          </label>
          <label className="field">Cards shown initially
            <select value={rv.initialCards} disabled={off || !detail.showRecentlyViewed} onChange={(e) => setRecent({ initialCards: Number(e.currentTarget.value) })}>
              {initialCardChoices.map((c) => <option key={c} value={c}>{c} cards</option>)}
            </select>
          </label>
        </div>
      </Block>

      {error && <p className="error" role="alert">{error}</p>}
      {canManage && (
        <div className={`sa-bar ${dirty ? "dirty" : ""}`}>
          <span>{dirty ? "You have unsaved changes" : "All changes saved"}</span>
          <div>
            {dirty && <button type="button" disabled={saving} onClick={() => { setAll(saved<All>() ?? initial); setError(""); }}>Discard</button>}
            <button type="submit" className="primary" disabled={!dirty || saving}>{saving ? "Saving..." : "Save product page settings"}</button>
          </div>
        </div>
      )}
    </form>
  );
}

export function ProductPageSettings() {
  const f = useApi<ProductFilterSetting[]>(`${base}/product-filters`);
  const l = useApi<ProductListingSettings>(`${base}/product-listing`);
  const d = useApi<ProductDetailSettings>(`${base}/product-detail`);
  const { can } = useCan();
  if (f.data && l.data && d.data) return <Editor initial={{ filters: f.data, listing: l.data, detail: d.data }} canManage={can("online_store.manage")} />;
  const error = f.error || l.error || d.error;
  return (
    <section className="card">
      <h3>Product pages</h3>
      {error ? <p role="alert">{error} <button type="button" onClick={() => { f.reload(); l.reload(); d.reload(); }}>Try again</button></p> : <p role="status">Loading product page settings...</p>}
    </section>
  );
}
