"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { useCan } from "@/lib/perms";
import { productFilterNames, type ProductFilterSetting } from "@/lib/productFilters";
import { useApi } from "./hooks";
import { Switch } from "./Switch";
import { useDirty, useUnsavedGuard } from "./unsaved";

const path = "/online-store/preferences/product-filters";

function Editor({ initial, canManage }: { initial: ProductFilterSetting[]; canManage: boolean }) {
  const [filters, setFilters] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const { dirty, markSaved, saved } = useDirty(filters);

  function move(index: number, offset: -1 | 1) {
    const target = index + offset;
    if (target < 0 || target >= filters.length) return;
    const next = [...filters];
    [next[index], next[target]] = [next[target], next[index]];
    setFilters(next);
  }

  async function save() {
    if (!canManage || pending.current) return false;
    if (!dirty) return true;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await api<ProductFilterSetting[]>(path, { method: "PUT", json: filters, toast: "Product filters saved" });
      setFilters(result);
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

  return <>
    {guard}
    <div className="pagehead">
      <h2>Product Filter Setting</h2>
      {canManage && <span className="headtools">
        {dirty && <button type="button" disabled={saving} onClick={() => {
          const baseline = saved<ProductFilterSetting[]>();
          if (baseline) setFilters(baseline);
          setError("");
        }}>Discard</button>}
        <button type="button" className="primary" onClick={() => void save()} disabled={!dirty || saving}>{saving ? "Saving..." : "Save"}</button>
      </span>}
    </div>
    {error && <div className="error" role="alert">{error}</div>}
    <div className="pf-wrap">
      <nav className="pf-nav" aria-label="Preferences">
        <Link className="pf-nav-link" href="/admin/online-store/preferences">Preferences</Link>
        <span className="pf-nav-link on" aria-current="page">Product Filter Setting</span>
      </nav>
      <div className="pf-main">
        <section className="card pf-sec">
          <header><h3>Collection filters</h3><p>This order applies to the desktop sidebar and mobile filter drawer in every market.</p></header>
          <ul className="product-filter-settings">
            {filters.map(({ id, visible }, index) => {
              const label = productFilterNames[id];
              return <li key={id}>
                <strong>{label}</strong>
                <div className="product-filter-actions">
                  <button type="button" aria-label={`Move ${label} up`} disabled={!canManage || saving || index === 0} onClick={() => move(index, -1)}>Move up</button>
                  <button type="button" aria-label={`Move ${label} down`} disabled={!canManage || saving || index === filters.length - 1} onClick={() => move(index, 1)}>Move down</button>
                  <Switch label={`Show ${label} filter`} checked={visible} disabled={!canManage || saving} onChange={(checked) => {
                    setFilters((current) => current.map((entry) => entry.id === id ? { ...entry, visible: checked } : entry));
                  }} />
                </div>
              </li>;
            })}
          </ul>
        </section>
      </div>
    </div>
  </>;
}

export function ProductFilterSettings() {
  const { data, error, reload } = useApi<ProductFilterSetting[]>(path);
  const { can } = useCan();
  if (data) return <Editor initial={data} canManage={can("online_store.manage")} />;
  return <>
    <div className="pagehead"><h2>Product Filter Setting</h2></div>
    {error ? <div className="error" role="alert">{error} <button type="button" onClick={reload}>Try again</button></div> : <p role="status">Loading product filters...</p>}
  </>;
}
