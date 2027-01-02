"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useCan } from "@/lib/perms";
import { internationalNumber, orderWhatsAppUrl } from "@/lib/orderWhatsApp";
import { FilterSearch } from "@/components/admin/OrderSearch";
import { CompactListSort, ListSortHeading, type ListSort } from "@/components/admin/ListSort";
import type { OrderFilter } from "../../../../../shared/orderSearchFilters";
import { importedFilters, type importedSorts, type ImportedFilter, type ImportedOptions } from "../../../../../shared/existingOrderList";
import styles from "./orders.module.css";

type Row = Record<"number" | "name" | "email" | "phone" | "placed" | "payment" | "fulfillment" | "currency" | "total" | "products" | "marketing" | "street" | "city" | "province" | "zip" | "country" | "year" | "customerType" | "tags", string>;
type List = { rows: Row[]; count: number; options: ImportedOptions };
type Chat = { number: string; phone: string; country: string; text: string };
const path = "/existing-orders";
type Sort = ListSort<typeof importedSorts[number]>;
const headings = [["number", "Order ID"], ["placed", "Date"], ["name", "Customer"], ["products", "Products"], ["street", "Billing address"], ["marketing", "Marketing"]] as const;
const labels = { country: "Country", year: "Year", customerType: "Customer type", city: "Billing city", province: "Billing province", payment: "Payment", fulfillment: "Fulfillment", marketing: "Marketing" };
const initial = { q: "", page: 1, selections: {} as Partial<Record<ImportedFilter, OrderFilter>>, order: { sort: "placed", dir: "desc" } as Sort };

export default function ExistingOrders() {
  const { can } = useCan();
  const manage = can("orders.manage");
  const [filters, setFilters] = useState(initial);
  const [data, setData] = useState<List>();
  const [selected, select] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, report] = useState("");
  const [error, setError] = useState("");
  const [chats, setChats] = useState<Chat[]>([]);
  const [loading, setLoading] = useState(true);
  const rows = data?.rows ?? [];
  const fields = Object.fromEntries(importedFilters.map(key => [key, {
    label: labels[key],
    options: (data?.options[key] ?? []).map(value => [value, value || "Unknown"]),
  }])) as Record<ImportedFilter, { label: string; options: [string, string][] }>;
  const available = importedFilters.filter(key => fields[key].options.some(([value]) => value) || key === "marketing" || filters.selections[key]);
  const setSort = (order: Sort) => change({ order });
  const picked = rows.filter(r => selected.includes(r.number));

  function change(next: Partial<typeof initial>) {
    select([]);
    setChats([]);
    setLoading(true);
    setFilters({ ...filters, page: 1, ...next });
  }

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ q: filters.q, page: String(filters.page), ...filters.order });
      for (const key of importedFilters) {
        const choice = filters.selections[key];
        if (!choice) continue;
        params.set(key + "Op", choice.operator);
        for (const value of choice.values) params.append(key, value);
      }
      try {
        const result = await api<List>(path + "?" + params);
        if (active) { setData(result); setError(""); }
      } catch (e) {
        if (active) { setData(undefined); setError((e as Error).message); }
      } finally {
        if (active) setLoading(false);
      }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [filters]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setChats([]);
    report("");
    try { await action(); }
    catch (e) { report((e as Error).message); }
    finally { setBusy(false); }
  }

  function upload(file: File) {
    if (!confirm("Import " + file.name + "? Matching order names will be updated. Use exports from one Shopify store only.")) return;
    void run(async () => {
      const response = await fetch("/api/admin" + path + "/import", {
        method: "POST", headers: { "Content-Type": "text/csv" }, body: file,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || typeof result.count !== "number") throw Error(result.error || "Import failed. Check the CSV and 10 MB limit.");
      report(result.count + " orders imported or updated.");
      change(initial);
    });
  }

  function announce(channel: "email" | "whatsapp") {
    if (channel === "email" && !confirm("Send the Existing order announcement to the selected addresses? Confirm you have permission to contact these customers. Duplicate addresses receive one email.")) return;
    void run(async () => {
      const options = { method: "POST", json: { numbers: selected, channel }, toast: false as const };
      if (channel === "whatsapp") {
        setChats(await api<Chat[]>(path + "/announce", options));
        return;
      }
      const results = await api<{ number: string; status: string }[]>(path + "/announce", options);
      const issues = results.filter(r => r.status !== "sent");
      report((results.length - issues.length) + " emails sent. " + issues.map(r => r.number + " " + r.status).join(", "));
      select([]);
    });
  }

  return <>
    <div className="pagehead"><h2>Existing Orders</h2>
      <span className="headtools">
        {manage && <button className="primary" disabled={busy} onClick={() => document.getElementById("orders-file")?.click()}>Import Shopify CSV</button>}
      {can("settings.manage") && <Link className="btn-link" href="/admin/settings/notifications">Edit announcement templates</Link>}
      </span>
    </div>
    <section className={styles.panel}>
      <fieldset disabled={busy}>
        {manage && <input id="orders-file" type="file" hidden accept=".csv,text/csv" onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) upload(file);
        }} />}
        <div className={"order-toolbar " + styles.toolbar} role="search">
          <FilterSearch<ImportedFilter> keys={available} fields={fields} filters={filters.selections} query={filters.q}
            onQueryChange={q => change({ q })}
            onFilterChange={(key, choice) => change({ selections: { ...filters.selections, [key]: choice } })}
            onClear={() => change({ q: "", selections: {} })} />
        </div>
        {manage && <div className={"card " + styles.bar}>
          <label className="check"><input type="checkbox" aria-label="Select this page" disabled={loading || !rows.length}
            checked={!!rows.length && selected.length === rows.length} onChange={e => { setChats([]); select(e.target.checked ? rows.map(r => r.number) : []); }} /> Select page</label>
          <strong>{selected.length} selected</strong>
          <button className="primary" disabled={!picked.some(r => r.email)} onClick={() => announce("email")}>Send email</button>
          <button disabled={!picked.some(r => r.phone)} onClick={() => announce("whatsapp")}>Prepare WhatsApp</button>
          <small>Check consent before sending announcements. Select up to 50 orders per page.</small>
        </div>}
        {(busy || message) && <div className="card" role="status">{busy ? "Working..." : message}</div>}
        {chats.length > 0 && <div className={"card " + styles.queue}>
          <strong>Review and send each message in WhatsApp</strong>
          {chats.map(chat => {
            const phone = internationalNumber(chat.phone, chat.country);
            return <p key={chat.number}>{chat.number} {phone
              ? <a target="_blank" rel="noreferrer" href={orderWhatsAppUrl(phone, chat.text)}>Open +{phone}</a>
              : "Missing or invalid international number"}<br />{chat.text}</p>;
          })}
        </div>}
        {error && <p className="error" role="alert">{error}</p>}
        {loading ? <p>Loading orders...</p> : data && <>
          <div className="pl-list labelled-admin-list">
            <CompactListSort options={headings} value={filters.order} onChange={setSort} />
            <div className={"admin-list-head " + styles.row + " " + styles.head + (manage ? " has-chk" : "")}>
              <span className="list-sort-fields">
                {headings.slice(0, 2).map(([sort, label]) => <ListSortHeading key={sort} label={label} sort={sort} value={filters.order} onChange={setSort} />)}
              </span>
              {headings.slice(2).map(([sort, label]) => <ListSortHeading key={sort} label={label} sort={sort} value={filters.order} onChange={setSort} />)}
            </div>
            {rows.map(r => {
              const address = [r.street, r.city, r.province, r.zip, r.country].filter(Boolean).join(", ");
              const checked = selected.includes(r.number);
              return <div key={r.number} className={"od-wrap" + (checked ? " sel" : "")}>
                {manage && <input className="od-chk" type="checkbox" aria-label={"Select " + r.number} checked={checked}
                  onChange={e => { setChats([]); select(e.target.checked ? [...selected, r.number] : selected.filter(n => n !== r.number)); }} />}
                <div className={"od-row " + styles.row + (manage ? " has-chk" : "")}>
                  <span className="od-num"><span className="list-field-label">Order ID / Date</span><b>{r.number}</b><small>{r.placed.slice(0, 10)}</small>
                    {r.total && <b>{r.currency} {r.total}</b>}
                  </span>
                  <span className="od-who"><span className="list-field-label">Customer</span><b>{r.name || "Guest"}</b>
                    {r.email && <small>{r.email}</small>}{r.phone && <small>{r.phone}</small>}
                    {r.customerType && <span className="chip">{r.customerType}</span>}
                  </span>
                  <span><span className="list-field-label">Products</span>{r.products || "No product details"}{r.tags && <small>{r.tags}</small>}
                    {(r.payment || r.fulfillment) && <small>{[r.payment, r.fulfillment].filter(Boolean).join(" / ")}</small>}
                  </span>
                  <span><span className="list-field-label">Billing address</span><small>{address || "Unknown"}</small></span>
                  <span><span className="list-field-label">Marketing</span><small>{r.marketing || "Unknown"}</small></span>
                </div>
              </div>;
            })}
          </div>
          {!rows.length && <p>No matching orders. Check filters or import a Shopify Orders CSV.</p>}
          <div className={"card " + styles.bar}>
            <span>{data.count} orders / Page {filters.page} of {Math.max(1, Math.ceil(data.count / 50))}</span>
            <button disabled={filters.page === 1} onClick={() => change({ page: filters.page - 1 })}>Previous</button>
            <button disabled={filters.page * 50 >= data.count} onClick={() => change({ page: filters.page + 1 })}>Next</button>
          </div>
        </>}
      </fieldset>
    </section>
  </>;
}
