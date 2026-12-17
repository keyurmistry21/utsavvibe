"use client";

import Link from "next/link";
import { useState } from "react";
import { api, toMajor, toMinor, type Market } from "@/lib/api";
import { useCan } from "@/lib/perms";
import { money } from "@/lib/validators";
import { useApi } from "./hooks";
import { useUnsavedGuard } from "./unsaved";
import { Select } from "../Select";
import { ArrowLeft } from "../Icons";

type PriceField = "amount" | "compareAt";
type VariantPrice = {
  id: string; title: string;
  amount: number | null; compareAt: number | null;
  marketAmount: number | null; marketCompareAt: number | null;
};
type ProductPrices = { id: string; title: string; status: string; thumbUrl: string | null; variants: VariantPrice[] };
type Data = { market: { id: string; currency: string }; locationId: string | null; query: string; products: ProductPrices[] };
type Store = { id: string; marketId: string; name: string };
type Row = { product: ProductPrices; variant: VariantPrice };
type Edits = Record<string, { row: Row; values: Partial<Record<PriceField, string>> }>;
const priceFields = ["amount", "compareAt"] as const;
const priceOptions = { max: 1_000_000 };
const basePrice = (variant: VariantPrice, field: PriceField) => field === "amount" ? variant.marketAmount : variant.marketCompareAt;
const formatPrice = (amount: number | null) => toMajor(amount ?? undefined);
const parsePrice = (value: string) => value.trim() ? toMinor(value) : null;

export function PriceList() {
  const { data: markets, error } = useApi<Market[]>("/markets");
  if (error) return <div className="error">{error}</div>;
  if (!markets) return null;
  const active = markets.filter(({ active }) => active);
  if (!active.length) return <div className="card muted">Add an active market first.</div>;
  return <PriceTable markets={active} />;
}

function PriceTable({ markets }: { markets: Market[] }) {
  const { can } = useCan();
  const manage = can("products.manage");
  const [marketId, setMarketId] = useState(markets[0].id);
  const [locationId, setLocationId] = useState("");
  const [q, setQ] = useState("");
  const stores = useApi<Store[]>("/products/pricing/locations");
  const locations = (stores.data ?? []).filter((location) => location.marketId === marketId);
  const selectedStore = locations.find(({ id }) => id === locationId);
  const params = new URLSearchParams({ marketId, q: q.trim(), ...(locationId && { locationId }) });
  const { data, error, reload } = useApi<Data>("/products/prices/list?" + params.toString());
  const [previousData, setPreviousData] = useState<Data | null>(null);
  const current = data?.market.id === marketId && data.locationId === (locationId || null) && data.query === q.trim() && data !== previousData ? data : null;
  const rows = (current?.products ?? []).flatMap((product) =>
    product.variants.filter((variant) => variant.marketAmount != null).map((variant) => ({ product, variant }))
  );

  const [edits, setEdits] = useState<Edits>({});
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [pct, setPct] = useState("");
  const [bulkField, setBulkField] = useState<PriceField>("amount");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const changes = Object.values(edits).flatMap(({ row, values }) => {
    const changed = Object.fromEntries(priceFields.flatMap((field) => {
      const value = values[field];
      if (value === undefined || (!money(value, { ...priceOptions, required: false }) && parsePrice(value) === row.variant[field])) return [];
      return [[field, value]];
    })) as Partial<Record<PriceField, string>>;
    return Object.keys(changed).length ? [{ row, values: changed }] : [];
  });
  const changedIds = new Set(changes.map(({ row }) => row.variant.id));
  const dirty = changes.length > 0;
  const raw = (variant: VariantPrice, field: PriceField) => edits[variant.id]?.values[field] ?? formatPrice(variant[field]);
  const effective = (variant: VariantPrice, field: PriceField) => {
    const value = raw(variant, field);
    if (value.trim()) return money(value, { ...priceOptions, required: false }) ? null : parsePrice(value);
    return locationId ? basePrice(variant, field) : null;
  };

  function changeScope(nextMarket: string, nextLocation: string) {
    if (saving || (dirty && !confirm("Discard your price changes and switch views?"))) return;
    setMarketId(nextMarket);
    setLocationId(nextLocation);
    setEdits({});
    setMsg("");
    setErr("");
  }

  function editPrices(field: PriceField, updates: { row: Row; value: string }[]) {
    setEdits((previous) => {
      const next = { ...previous };
      for (const { row, value } of updates) {
        const id = row.variant.id;
        const original = next[id]?.row ?? row;
        const values = { ...next[id]?.values };
        if (value === formatPrice(original.variant[field])) delete values[field];
        else values[field] = value;
        if (Object.keys(values).length) next[id] = { row: original, values };
        else delete next[id];
      }
      return next;
    });
    setErr("");
    setMsg("");
  }

  function replaceAll() {
    const issue = money(from, { ...priceOptions, label: "price to replace" }) || money(to, { ...priceOptions, label: "new price" });
    if (issue) { setErr(issue); return; }
    const matches = rows.filter(({ variant }) => effective(variant, bulkField) === toMinor(from));
    editPrices(bulkField, matches.map((row) => ({ row, value: to })));
    setMsg(matches.length ? `${matches.length} matching prices updated. Review and save your changes.` : "No prices in the results match that amount.");
  }

  function adjust() {
    const percentage = Number(pct);
    if (!Number.isFinite(percentage) || !percentage) { setErr("Enter a percentage, like 10 or -5."); return; }
    const updates = rows.flatMap((row) => {
      const amount = effective(row.variant, bulkField);
      return amount == null ? [] : [{ row, value: toMajor(Math.max(0, Math.round(amount * (1 + percentage / 100)))) }];
    });
    if (updates.some(({ value }) => !!money(value, priceOptions))) { setErr("That adjustment would exceed the price limit."); return; }
    editPrices(bulkField, updates);
    setMsg(updates.length ? `${updates.length} prices adjusted. Review and save your changes.` : "No prices in the results to adjust.");
  }

  async function save(): Promise<boolean> {
    if (!manage || saving || !dirty) return false;
    setErr("");
    setMsg("");
    if (changes.length > 2000) { setErr("Save up to 2,000 prices at once. Discard these changes and narrow the search before applying another bulk edit."); return false; }
    const updates: { variantId: string; amount?: number | null; compareAt?: number | null }[] = [];
    for (const { row: { product, variant }, values } of changes) {
      const update: (typeof updates)[number] = { variantId: variant.id };
      const title = variant.title === "Default" ? product.title : `${product.title} (${variant.title})`;
      for (const field of priceFields) {
        const value = values[field];
        if (value === undefined) continue;
        const issue = money(value, { ...priceOptions, required: field === "amount" && !locationId, label: field === "amount" ? "selling price" : "compare-at price" });
        if (issue) { setErr(`${title}: ${issue}`); return false; }
        update[field] = parsePrice(value);
      }
      const selling = effective(variant, "amount");
      if (update.compareAt != null && selling != null && update.compareAt <= selling) {
        setErr(`${title}: Compare-at price must be higher than the selling price.`);
        return false;
      }
      updates.push(update);
    }
    setSaving(true);
    try {
      const result = await api<{ updated: number }>("/products/prices/list", {
        method: "PUT", json: { marketId, ...(locationId && { locationId }), rows: updates },
      });
      setMsg(`${result.updated} price${result.updated === 1 ? "" : "s"} saved${selectedStore ? ` for ${selectedStore.name}` : ""}.`);
      setEdits({});
      setPreviousData(data);
      reload();
      return true;
    } catch (error) {
      setErr((error as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  const { guard } = useUnsavedGuard(dirty, save);
  const bulkDisabled = saving || !rows.length;
  const currency = markets.find((market) => market.id === marketId)?.currency ?? "";

  return (
    <>
      {guard}
      <div className="pagehead prc-head">
        <div>
          <Link className="prc-back" href="/admin/products"><ArrowLeft /> Products</Link>
          <h2>Prices by market</h2>
          <p className="muted">Edit the market defaults or choose a store to update its prices in bulk.</p>
        </div>
        {manage && (
          <div className="actions">
            {dirty && <button disabled={saving} onClick={() => {
              if (confirm("Discard your price changes?")) { setEdits({}); setErr(""); setMsg(""); }
            }}>Discard</button>}
            <button className="primary" disabled={saving || !dirty} onClick={() => void save()}>
              {saving ? "Saving..." : dirty ? `Save ${changes.length} change${changes.length === 1 ? "" : "s"}` : "Save"}
            </button>
          </div>
        )}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {msg && <p className="okmsg" role="status">{msg}</p>}
      {error && <p className="error" role="alert">{error} <button className="link" onClick={reload}>Try again</button></p>}
      {stores.error && <p className="error" role="alert">Could not load locations. <button className="link" onClick={stores.reload}>Try again</button></p>}
      <section className="card prc-tools" aria-label="Which prices to edit">
        <div className="prc-scope">
          <div className="field">
            <label htmlFor="pl-market">Market</label>
            <Select id="pl-market" value={marketId} disabled={saving} onChange={(event) => changeScope(event.target.value, "")}>
              {markets.map((market) => <option key={market.id} value={market.id}>{market.name} ({market.code})</option>)}
            </Select>
          </div>
          <div className="field">
            <label htmlFor="pl-location">Location</label>
            <Select id="pl-location" value={locationId} disabled={saving || !locations.length} onChange={(event) => changeScope(marketId, event.target.value)}>
              <option value="">All locations (market default)</option>
              {locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
            </Select>
          </div>
          <div className="field"><label htmlFor="pl-q">Search products</label><input id="pl-q" disabled={saving} value={q} onChange={(event) => setQ(event.target.value)} placeholder="Product name" /></div>
        </div>
        {locationId && <p className="muted prc-note">Clear a store price or compare-at price to use its market default. The market value appears in the empty field.</p>}
        {manage && (
          <div className="prc-bulk">
            <div className="prc-bulk-h"><b>Bulk change</b><span className="muted">Applies to the {rows.length} row{rows.length === 1 ? "" : "s"} shown below.</span></div>
            <div className="prc-bulk-row">
              <div className="field">
                <label htmlFor="pl-bulk-field">Change</label>
                <Select id="pl-bulk-field" value={bulkField} disabled={saving} onChange={(event) => setBulkField(event.target.value as PriceField)}>
                  <option value="amount">Selling price</option><option value="compareAt">Compare-at price</option>
                </Select>
              </div>
              <div className="prc-op">
                <div className="field"><label htmlFor="pl-from">Replace price</label><input id="pl-from" inputMode="decimal" disabled={saving} value={from} onChange={(event) => setFrom(event.target.value)} placeholder="311.00" /></div>
                <div className="field"><label htmlFor="pl-to">With</label><input id="pl-to" inputMode="decimal" disabled={saving} value={to} onChange={(event) => setTo(event.target.value)} placeholder="411.00" /></div>
                <button onClick={replaceAll} disabled={bulkDisabled}>Replace</button>
              </div>
              <div className="prc-op">
                <div className="field"><label htmlFor="pl-pct">Adjust by %</label><input id="pl-pct" inputMode="decimal" disabled={saving} value={pct} onChange={(event) => setPct(event.target.value)} placeholder="10 or -5" /></div>
                <button onClick={adjust} disabled={bulkDisabled}>Apply</button>
              </div>
            </div>
          </div>
        )}
      </section>
      {current?.products.length === 500 && <p className="muted">Showing up to 500 products. Narrow the search to target a specific group.</p>}
      <section className="card prc-table" aria-label="Prices">
        <table>
          <thead><tr><th>Product</th><th className="r">Price ({currency})</th><th className="r">Compare-at price ({currency})</th></tr></thead>
          <tbody>
            {rows.map((row) => {
              const { product, variant } = row;
              return (
                <tr key={variant.id} className={changedIds.has(variant.id) ? "dirty" : ""}>
                  <td>
                    <Link href={`/admin/products/${product.id}`} className="prc-prod">
                      {product.thumbUrl ? <img src={product.thumbUrl} alt="" width={40} height={40} /> : <span className="prc-thumb" />}
                      <span>
                        <b>{product.title}</b>
                        <small>{variant.title !== "Default" && <span>{variant.title}</span>}{product.status !== "active" && <span className="badge">{product.status}</span>}</small>
                      </span>
                    </Link>
                  </td>
                  {priceFields.map((field) => (
                    <td key={field} className="r">
                      <span className="prc-lbl" aria-hidden="true">{field === "amount" ? "Price" : "Compare-at"} ({currency})</span>
                      <input className="prc-price" inputMode="decimal" disabled={!manage || saving}
                        value={raw(variant, field)} onChange={(event) => editPrices(field, [{ row, value: event.target.value }])}
                        placeholder={locationId ? formatPrice(basePrice(variant, field)) || "Optional" : field === "compareAt" ? "Optional" : undefined}
                        aria-label={`${field === "amount" ? "Selling price" : "Compare-at price"} for ${product.title} ${variant.title}`} />
                    </td>
                  ))}
                </tr>
              );
            })}
            {!current && !error && <tr><td colSpan={3} className="muted">Loading prices...</td></tr>}
            {current && !rows.length && <tr><td colSpan={3} className="muted">{q.trim() ? "No products match your search." : "No products are priced in this market."}</td></tr>}
          </tbody>
        </table>
      </section>
    </>
  );
}
