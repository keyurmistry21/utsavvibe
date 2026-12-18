"use client";

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import type { ProductListingSettings } from "@/lib/productListingSettings";
import { listingPrice, listingTitle, type ProductListing } from "@/lib/productListings";
import { collectionVariantOptions } from "@/lib/collectionOptions";
import { money } from "@/lib/api";
import { productFilterNames, type ProductFilterId, type ProductFilterSetting } from "@/lib/productFilters";
import { ProductGrid } from "./ProductGrid";

type PriceRange = [number, number];
type Availability = "" | "in-stock" | "sold-out";
type Sort = "featured" | "low" | "high" | "az";
type OptionFilter = "sizes" | "colors" | "tags" | "locations";
type FilterOptions = Record<OptionFilter, string[]> & { bounds: PriceRange | null; locationNames: Map<string, string> };
const optionKeys = { location: "locations", category: "tags", size: "sizes", color: "colors" } as const;
type Filters = Record<OptionFilter, string[]> & { availability: Availability; price: PriceRange | null };
const emptyFilters: Filters = { locations: [], sizes: [], colors: [], tags: [], availability: "", price: null };
const mobileFilterQuery = "(max-width: 767px)";

function priceLabel(value: number, currency: string) {
  return currency ? money(value, currency) : (value / 100).toFixed(2);
}

function PriceSlider({ bounds, selected, currency, onChange }: {
  bounds: PriceRange; selected: PriceRange | null; currency: string; onChange: (price: PriceRange | null) => void;
}) {
  const [minimum, maximum] = bounds;
  const [low, high] = selected ?? bounds;
  const toPercent = (value: number) => (value - minimum) / (maximum - minimum) * 100;
  const style = { "--cf-from": toPercent(low) + "%", "--cf-to": toPercent(high) + "%" } as CSSProperties;

  function update(nextLow: number, nextHigh: number) {
    onChange(nextLow === minimum && nextHigh === maximum ? null : [nextLow, nextHigh]);
  }

  return (
    <fieldset className="cf-price">
      <legend className="cf-sr-only">Price range</legend>
      <div className="cf-slider" style={style} onPointerDown={(event) => {
        if (event.target !== event.currentTarget || event.button !== 0) return;
        const track = event.currentTarget.getBoundingClientRect();
        const fraction = (event.clientX - track.left - 10) / (track.width - 20);
        const value = Math.round(minimum + Math.max(0, Math.min(1, fraction)) * (maximum - minimum));
        if (Math.abs(value - low) < Math.abs(value - high) || (low === high && value < low)) update(Math.min(value, high), high);
        else update(low, Math.max(value, low));
      }}>
        <div className="cf-slider-track" aria-hidden="true"><span /></div>
        <input type="range" min={minimum} max={maximum} step={1} value={low} className={low === high && low > minimum ? "cf-thumb-front" : undefined}
          aria-label="Minimum price" aria-valuetext={priceLabel(low, currency)}
          onChange={(event) => update(Math.min(event.currentTarget.valueAsNumber, high), high)} />
        <input type="range" min={minimum} max={maximum} step={1} value={high}
          aria-label="Maximum price" aria-valuetext={priceLabel(high, currency)}
          onChange={(event) => update(low, Math.max(event.currentTarget.valueAsNumber, low))} />
      </div>
      <div className="cf-price-values">
        <span>{priceLabel(low, currency)}</span><span>{priceLabel(high, currency)}</span>
      </div>
    </fieldset>
  );
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="cf-group" open>
      <summary>{label}</summary>
      <div className="cf-options">{children}</div>
    </details>
  );
}

function FilterFields({ filters, update, options, currency, groups }: {
  filters: Filters;
  update: (filters: Filters) => void;
  options: FilterOptions;
  currency: string;
  groups: ProductFilterId[];
}) {
  const toggle = (key: OptionFilter, value: string) => {
    const selected = filters[key];
    update({ ...filters, [key]: selected.includes(value) ? selected.filter((option) => option !== value) : [...selected, value] });
  };
  return groups.map((id) => {
    if (id === "price") return options.bounds && (
      <FilterGroup key={id} label={currency ? `Price (${currency})` : "Price"}>
        <PriceSlider bounds={options.bounds} selected={filters.price} currency={currency} onChange={(price) => update({ ...filters, price })} />
      </FilterGroup>
    );
    if (id === "availability") return (
      <FilterGroup key={id} label="Availability">
        {([["in-stock", "In stock"], ["sold-out", "Out of stock"]] as const).map(([value, label]) => (
          <label key={value} className="cf-check">
            <input type="checkbox" checked={filters.availability === value} onChange={(event) => update({ ...filters, availability: event.target.checked ? value : "" })} />
            <span>{label}</span>
          </label>
        ))}
      </FilterGroup>
    );
    const key = optionKeys[id];
    return (
      <FilterGroup key={id} label={productFilterNames[id]}>
        {options[key].map((value) => <label className="cf-check" key={value}>
          <input type="checkbox" checked={filters[key].includes(value)} onChange={() => toggle(key, value)} /> <span>{key === "locations" ? options.locationNames.get(value) : value}</span>
        </label>)}
      </FilterGroup>
    );
  });
}

export function FilteredGrid({ market, listings, filterSettings, listingSettings }: {
  market: string;
  listings: ProductListing[];
  filterSettings: ProductFilterSetting[];
  listingSettings: ProductListingSettings;
}) {
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [draft, setDraft] = useState<Filters | null>(null);
  const [sort, setSort] = useState<Sort>("featured");
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogId = useId();
  const currency = listings[0]?.product.currency ?? "";

  useEffect(() => {
    const mobile = window.matchMedia(mobileFilterQuery);
    const closeOnDesktop = () => { if (!mobile.matches && dialog.current?.open) dialog.current.close(); };
    mobile.addEventListener("change", closeOnDesktop);
    return () => mobile.removeEventListener("change", closeOnDesktop);
  }, []);

  const { rows, options } = useMemo(() => {
    const sizes = new Set<string>();
    const colors = new Set<string>();
    const tags = new Set<string>();
    const locationNames = new Map<string, string>();
    let min = Infinity;
    let max = -Infinity;
    const rows = listings.map((listing) => {
      const { product, variant } = listing;
      product.tags.forEach((tag) => tags.add(tag));
      const dimensions = collectionVariantOptions(variant?.options ?? {});
      dimensions.sizes.forEach((size) => sizes.add(size));
      dimensions.colors.forEach((color) => colors.add(color));
      const price = listingPrice(variant);
      if (price !== null) {
        min = Math.min(min, price);
        max = Math.max(max, price);
      }
      const stockLocations = variant?.inStock ? variant.stockLocations ?? [] : [];
      for (const { id, name } of stockLocations) locationNames.set(id, name);
      return { listing, price, dimensions, inStock: variant?.inStock ?? false, locations: stockLocations.map(({ id }) => id) };
    });
    const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
    const bounds: PriceRange | null = min < max ? [min, max] : null;
    const locations = [...locationNames].sort((a, b) => byName(a[1], b[1])).map(([id]) => id);
    return { rows, options: { locations, locationNames, sizes: [...sizes].sort(byName), colors: [...colors].sort(byName), tags: [...tags].sort(byName), bounds } };
  }, [listings]);

  const shown = useMemo(() => {
    const matchOptions = (selected: string[], options: string[]) => !selected.length || selected.some((value) => options.includes(value));
    const result = rows.filter(({ listing: { product }, price, dimensions, inStock, locations }) => {
      if (!matchOptions(filters.locations, locations)) return false;
      if (filters.price && (price === null || price < filters.price[0] || price > filters.price[1])) return false;
      if (filters.tags.length && !filters.tags.some((tag) => product.tags.includes(tag))) return false;
      if (!matchOptions(filters.sizes, dimensions.sizes) || !matchOptions(filters.colors, dimensions.colors)) return false;
      return !filters.availability || inStock === (filters.availability === "in-stock");
    });
    if (sort === "low") result.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
    if (sort === "high") result.sort((a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity));
    if (sort === "az") result.sort((a, b) => listingTitle(a.listing).localeCompare(listingTitle(b.listing)));
    return result.map(({ listing }) => listing);
  }, [rows, filters, sort]);

  const groups = filterSettings.filter(({ id, visible }) => {
    if (!visible) return false;
    if (id === "availability") return true;
    if (id === "price") return options.bounds !== null;
    return options[optionKeys[id]].length > 0;
  }).map(({ id }) => id);
  const hasFilters = groups.length > 0;
  const active = filters.locations.length + filters.sizes.length + filters.colors.length + filters.tags.length + Number(!!filters.availability) + Number(!!filters.price);
  return (
    <div className={hasFilters ? "cf-layout" : "cf-layout cf-layout-full"}>
      {hasFilters && <aside className="cf-sidebar" aria-label="Collection filters">
        <div className="cf-heading"><h2>Filters</h2>{active > 0 && <button type="button" className="link cf-clear" onClick={() => setFilters(emptyFilters)}>Clear all</button>}</div>
        <FilterFields filters={filters} update={setFilters} options={options} currency={currency} groups={groups} />
      </aside>}
      <div className="cf-results">
        <div className="cf-toolbar">
          {hasFilters && <button type="button" className="cf-trigger" aria-haspopup="dialog" aria-controls={dialogId} aria-expanded={draft !== null} onClick={(event) => {
            const drawer = dialog.current;
            if (!drawer || drawer.open || !window.matchMedia(mobileFilterQuery).matches) return;
            event.currentTarget.focus();
            setDraft(filters);
            drawer.showModal();
          }}>Filters{active > 0 && ` (${active})`}</button>}
          <span className="cf-count" role="status">{shown.length} {shown.length === 1 ? "product" : "products"}</span>
          <label className="cf-sort">Sort by
            <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
              <option value="featured">Featured</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option><option value="az">Name: A to Z</option>
            </select>
          </label>
        </div>
        {shown.length ? <ProductGrid key={JSON.stringify([filters, sort])} market={market} listings={shown} settings={listingSettings} /> : <div className="sf-empty"><h3>No products match</h3><p>Try widening the price range or clearing a filter.</p></div>}
      </div>
      {hasFilters && <dialog id={dialogId} ref={dialog} className="cf-drawer" aria-labelledby={dialogId + "-heading"} onClose={() => setDraft(null)}
        onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <div className="cf-drawer-inner">
          <div className="cf-heading"><h2 id={dialogId + "-heading"}>Filters</h2><button type="button" className="cf-close" aria-label="Close filters" onClick={() => dialog.current?.close()}>×</button></div>
          <div className="cf-drawer-body">
            {draft && <FilterFields filters={draft} update={setDraft} options={options} currency={currency} groups={groups} />}
          </div>
          <div className="cf-drawer-actions">
            <button type="button" className="link cf-clear" onClick={() => setDraft(emptyFilters)}>Clear all</button>
            <button type="button" className="primary" onClick={() => { if (draft) setFilters(draft); dialog.current?.close(); }}>Apply filters</button>
          </div>
        </div>
      </dialog>}
    </div>
  );
}
