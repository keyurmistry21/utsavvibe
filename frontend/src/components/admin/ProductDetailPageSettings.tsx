"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { useCan } from "@/lib/perms";
import { initialCardChoices, productColumnChoices } from "@/lib/productListingSettings";
import type { ProductDetailSettings } from "@/lib/store";
import { useApi } from "./hooks";
import { Switch } from "./Switch";
import { useDirty, useUnsavedGuard } from "./unsaved";

const path = "/online-store/preferences/product-detail";
const preferences = "/admin/online-store/preferences";
const title = "Product Detail Page Setting";

function Editor({ initial, canManage }: { initial: ProductDetailSettings; canManage: boolean }) {
  const [settings, setSettings] = useState(initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const { dirty, markSaved, saved } = useDirty(settings);

  async function save() {
    if (!canManage || pending.current) return false;
    if (!dirty) return true;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      const updated = await api<ProductDetailSettings>(path, {
        method: "PUT", json: settings, toast: "Product detail page settings saved",
      });
      setSettings(updated);
      markSaved(updated);
      return true;
    } catch (error) {
      setError((error as Error).message);
      return false;
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  const { guard } = useUnsavedGuard(canManage && dirty, save);

  return <>
    {guard}
    <div className="pagehead">
      <h2>{title}</h2>
      {canManage && <span className="headtools">
        {dirty && <button type="button" disabled={saving} onClick={() => {
          setSettings(saved<ProductDetailSettings>() ?? initial);
          setError("");
        }}>Discard</button>}
        <button type="button" className="primary" disabled={!dirty || saving} onClick={() => void save()}>{saving ? "Saving..." : "Save"}</button>
      </span>}
    </div>
    {error && <div className="error" role="alert">{error}</div>}
    <div className="pf-wrap">
      <nav className="pf-nav" aria-label="Preferences">
        <Link className="pf-nav-link" href={preferences}>Preferences</Link>
        <span className="pf-nav-link on" aria-current="page">{title}</span>
      </nav>
      <div className="pf-main">
        <section className="card pf-sec">
          <header>
            <h3>Recently Viewed Products</h3>
            <p>Shows products the shopper opened on this browser below the reviews on product detail pages. This setting applies across all markets.</p>
          </header>
          <div className="toggleline">
            <Switch checked={settings.showRecentlyViewed}
              onChange={(showRecentlyViewed) => setSettings((current) => ({ ...current, showRecentlyViewed }))}
              disabled={!canManage || saving} label="Show Recently Viewed Products" />
            <span>Show Recently Viewed Products</span>
          </div>
          <div className="pf-grid2">
            <label className="field">Desktop columns
              <select value={settings.recentlyViewed.columns} disabled={!canManage || saving} onChange={(event) => {
                const columns = Number(event.currentTarget.value);
                setSettings((current) => ({ ...current, recentlyViewed: { ...current.recentlyViewed, columns } }));
              }}>
                {productColumnChoices.map((count) => <option key={count} value={count}>{count} columns</option>)}
              </select>
            </label>
            <label className="field">Cards shown initially
              <select value={settings.recentlyViewed.initialCards} disabled={!canManage || saving} onChange={(event) => {
                const initialCards = Number(event.currentTarget.value);
                setSettings((current) => ({ ...current, recentlyViewed: { ...current.recentlyViewed, initialCards } }));
              }}>
                {initialCardChoices.map((count) => <option key={count} value={count}>{count} cards</option>)}
              </select>
            </label>
          </div>
        </section>
      </div>
    </div>
  </>;
}

export function ProductDetailPageSettings() {
  const { data, error, reload } = useApi<ProductDetailSettings>(path);
  const { can } = useCan();
  if (data) return <Editor initial={data} canManage={can("online_store.manage")} />;
  return <>
    <div className="pagehead"><h2>{title}</h2><Link className="btn-link" href={preferences}>Preferences</Link></div>
    {error ? <div className="error" role="alert">{error} <button type="button" onClick={reload}>Try again</button></div>
      : <p role="status">Loading product detail page settings...</p>}
  </>;
}
