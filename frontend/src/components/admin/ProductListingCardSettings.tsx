"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { useCan } from "@/lib/perms";
import {
  initialCardChoices, productColumnChoices, productListingLoadingModes,
  type ProductListingLoadingMode, type ProductListingSettings,
} from "@/lib/productListingSettings";
import { useApi } from "./hooks";
import { useDirty, useUnsavedGuard } from "./unsaved";

const path = "/online-store/preferences/product-listing";
const title = "Product Listing Card Setting";

function Editor({ initial, canManage }: { initial: ProductListingSettings; canManage: boolean }) {
  const [settings, setSettings] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const { dirty, markSaved, saved } = useDirty(settings);

  async function save() {
    if (!canManage || pending.current) return false;
    if (!dirty) return true;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await api<ProductListingSettings>(path, { method: "PUT", json: settings, toast: "Product listing settings saved" });
      setSettings(result);
      markSaved(result);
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
  const disabled = !canManage || saving;

  return <>
    {guard}
    <div className="pagehead">
      <h2>{title}</h2>
      {canManage && <span className="headtools">
        {dirty && <button type="button" disabled={saving} onClick={() => {
          setSettings(saved<ProductListingSettings>() ?? initial);
          setError("");
        }}>Discard</button>}
        <button type="button" className="primary" disabled={!dirty || saving} onClick={() => void save()}>
          {saving ? "Saving..." : "Save"}
        </button>
      </span>}
    </div>
    {error && <div className="error" role="alert">{error}</div>}
    <div className="pf-wrap">
      <nav className="pf-nav" aria-label="Preferences">
        <Link className="pf-nav-link" href="/admin/online-store/preferences">Preferences</Link>
        <span className="pf-nav-link on" aria-current="page">{title}</span>
      </nav>
      <div className="pf-main">
        <section className="card pf-sec">
          <header><h3>Storefront product cards</h3><p>Applies across markets. The grid uses fewer columns on smaller screens.</p></header>
          <div className="pf-grid2">
            <label className="field">Desktop columns
              <select value={settings.columns} disabled={disabled} onChange={(event) => {
                setSettings({ ...settings, columns: Number(event.currentTarget.value) });
              }}>
                {productColumnChoices.map((count) => <option key={count} value={count}>{count} columns</option>)}
              </select>
            </label>
            <label className="field">Cards shown initially
              <select value={settings.initialCards} disabled={disabled} onChange={(event) => {
                setSettings({ ...settings, initialCards: Number(event.currentTarget.value) });
              }}>
                {initialCardChoices.map((count) => <option key={count} value={count}>{count} cards</option>)}
              </select>
            </label>
          </div>
          <label className="field">How to load more cards
            <select value={settings.loadingMode} disabled={disabled} onChange={(event) => {
              setSettings({ ...settings, loadingMode: event.currentTarget.value as ProductListingLoadingMode });
            }}>
              {Object.entries(productListingLoadingModes).map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
            </select>
          </label>
          <p className="muted">Each batch shows up to the number of cards set above.</p>
        </section>
      </div>
    </div>
  </>;
}

export function ProductListingCardSettings() {
  const { data, error, reload } = useApi<ProductListingSettings>(path);
  const { can } = useCan();
  if (data) return <Editor initial={data} canManage={can("online_store.manage")} />;
  return <>
    <div className="pagehead"><h2>{title}</h2></div>
    {error ? <div className="error" role="alert">{error} <button type="button" onClick={reload}>Try again</button></div>
      : <p role="status">Loading product listing settings...</p>}
  </>;
}
