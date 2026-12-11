"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { orderFilterKeys, orderSearchFields, type OrderFilter, type OrderFilterKey, type OrderFilters } from "../../../../shared/orderSearchFilters";

export function OrderSearch({ query, filters, onQueryChange, onFilterChange, onClear }: {
  query: string;
  filters: OrderFilters;
  onQueryChange: (value: string) => void;
  onFilterChange: (key: OrderFilterKey, selection: OrderFilter | undefined) => void;
  onClear: () => void;
}) {
  const [menu, setMenu] = useState<OrderFilterKey | "fields" | null>(null);
  const [operator, setOperator] = useState<OrderFilter["operator"]>("is");
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const menuId = useId();
  const field = menu && menu !== "fields" ? menu : null;
  const values = (field && filters[field]?.values) || [];
  const selectedKeys = orderFilterKeys.filter((key) => !!filters[key]?.values.length);

  useEffect(() => {
    if (!menu) return;
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setMenu(null);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [menu]);

  function openField(key: OrderFilterKey) {
    setOperator(filters[key]?.operator ?? "is");
    setMenu(key);
    requestAnimationFrame(() => panel.current?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus());
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && menu) {
      event.preventDefault();
      input.current?.focus();
      setMenu(null);
    }
    if (event.key === "ArrowDown" && event.target === input.current) {
      event.preventDefault();
      setMenu(menu ?? "fields");
      requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>("[data-order-filter-option]")?.focus());
    }
  }

  return <div className="order-search" ref={root} onKeyDown={handleKey} onBlur={(event) => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMenu(null);
  }}>
    <div className="order-search-line">
      <svg className="order-search-icon" viewBox="0 0 24 24" aria-hidden="true" onClick={() => input.current?.focus()}>
        <circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" />
      </svg>
      {selectedKeys.map((key) => {
        const filter = filters[key]!;
        const definition = orderSearchFields[key];
        const text = [definition.label, filter.operator === "is_not" ? "is not" : "is", filter.values
          .map((value) => definition.options.find(([option]) => option === value)?.[1] ?? value).join(", ")].join(" ");
        return <span className="order-search-chip" key={key}>
          <button type="button" className="order-search-chip-name" title={text} onClick={() => openField(key)}>{text}</button>
          <button type="button" className="order-search-chip-remove" aria-label={`Remove ${definition.label.toLowerCase()} filter`}
            onClick={() => { onFilterChange(key, undefined); if (field === key) setMenu("fields"); }}>×</button>
        </span>;
      })}
      <input ref={input} type="search" aria-label="Search and filter orders" role="combobox" aria-haspopup="dialog"
        aria-controls={menu ? menuId : undefined} aria-expanded={!!menu} value={query} maxLength={120}
        placeholder={selectedKeys.length ? "Search or add a filter" : "Search and filter"}
        onClick={() => setMenu("fields")} onFocus={() => setMenu("fields")}
        onChange={(e) => { const value = e.target.value; onQueryChange(value); setMenu(value ? null : "fields"); }} />
      {(!!query || !!selectedKeys.length) && <button type="button" className="order-search-clear"
        aria-label="Clear search and filters" onClick={() => { onClear(); input.current?.focus(); setMenu("fields"); }}>×</button>}
    </div>

    {menu && <div className="order-search-popover" id={menuId} ref={panel} role="dialog"
      aria-label={field ? orderSearchFields[field].label : "Choose an order filter"}>
      {field ? <>
        <div className="order-search-menuhead">
          <button type="button" aria-label="Back to filter types" onClick={() => {
            setMenu("fields");
            requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>("[data-order-filter-option]")?.focus());
          }}>‹</button>
          <strong>{orderSearchFields[field].label}</strong>
        </div>
        <div className="order-search-options" role="group" aria-label={`${orderSearchFields[field].label} values`}>
          {orderSearchFields[field].options.map(([value, label]) => <label className="order-search-option" key={value}>
            <input type="checkbox" checked={values.includes(value)} data-order-filter-option onChange={() => {
              const next = values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
              onFilterChange(field, next.length ? { operator, values: next } : undefined);
            }} />{label}
          </label>)}
        </div>
        <div className="order-search-operators" role="group" aria-label="Filter comparison">
          {(["is", "is_not"] as const).map((value) => <button type="button" key={value} aria-pressed={operator === value} onClick={() => {
            setOperator(value);
            if (values.length) onFilterChange(field, { operator: value, values });
          }}>{value === "is" ? "Is" : "Is not"}</button>)}
        </div>
      </> : <div className="order-search-menu">
        {orderFilterKeys.map((key) => <button type="button" data-order-filter-option key={key}
          onClick={() => openField(key)}>{orderSearchFields[key].label}<span aria-hidden="true">›</span></button>)}
      </div>}
    </div>}
  </div>;
}
