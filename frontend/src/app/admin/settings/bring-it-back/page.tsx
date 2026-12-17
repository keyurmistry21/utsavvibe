"use client";

import { useState } from "react";
import { useApi } from "@/components/admin/hooks";

type Store = { market: string; locationId: string | null; locationName: string | null };
type Entry = Store & { id: string; createdAt: string; productName: string; email: string; phone: string; country: string; region: string; city: string };
type Results = { rows: Entry[]; total: number; stores: Store[]; countries: string[] };

function midnight(date: string, next = false) {
  const d = new Date(date + "T00:00:00");
  if (next) d.setDate(d.getDate() + 1);
  return d.toISOString();
}

export default function RestockRequests() {
  const [query, setQuery] = useState("");
  const [market, setMarket] = useState("");
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApi<Results>("/settings/restock?page=" + page + "&" + query);
  const stores = data?.stores.filter(s => s.locationId && (!market || s.market === market)) ?? [];
  return <>
    <div className="pagehead"><h2>Bring is back</h2>
      <div className="actions">
        <a className="btn-link" href={`/api/admin/settings/restock/export.csv?${query}`} download>Export CSV</a>
        <button onClick={reload}>Refresh</button>
      </div></div>
    <section className="card">
      <form className="actions" style={{ flexWrap: "wrap", alignItems: "end", gap: 12 }}
        onReset={() => { setPage(1); setMarket(""); setQuery(""); }}
        onSubmit={event => {
          event.preventDefault();
          const params = new URLSearchParams();
          for (const [key, value] of new FormData(event.currentTarget)) {
            if (typeof value !== "string" || !value) continue;
            params.set(key, key === "from" || key === "until" ? midnight(value, key === "until") : value);
          }
          setPage(1);
          setQuery(params.toString());
        }}>
        <label className="field">Search<input name="q" type="search" maxLength={254} placeholder="Product, email, phone or city" /></label>
        <label className="field">From<input name="from" type="date" /></label>
        <label className="field">Through<input name="until" type="date" /></label>
        <label className="field">Market<select name="market" value={market} onChange={e => setMarket(e.target.value)}>
          <option value="">All markets</option>
          {Array.from(new Set(data?.stores.map(s => s.market))).map(m => <option key={m}>{m}</option>)}
        </select></label>
        <label className="field">Store<select name="location" key={market}>
          <option value="">All locations</option>
          {stores.map(s => <option key={s.market + s.locationId + s.locationName} value={s.locationId!}>{s.market} · {s.locationName}</option>)}
        </select></label>
        <label className="field">Visitor country<select name="country"><option value="">All countries</option>
          {data?.countries.map(c => <option key={c}>{c}</option>)}
        </select></label>
        <button className="primary">Apply filters</button><button type="reset">Clear</button>
      </form>
    </section>
    {error ? <p className="error">{error}</p> : !data ? <p>Loading requests…</p> :
      <section className="card">
        <h3>{data.total} {data.total === 1 ? "request" : "requests"}</h3>
        <div style={{ overflowX: "auto" }}>
          <table style={{ minWidth: 940, width: "100%" }}>
            <thead><tr><th>Date and time</th><th>Product and variant</th><th>Email</th><th>Phone</th><th>Market</th><th>Store</th><th>Visitor location (approx.)</th></tr></thead>
            <tbody>{data.rows.map(row => <tr key={row.id}>
              <td>{new Date(row.createdAt).toLocaleString()}</td><td>{row.productName}</td>
              <td><a href={"mailto:" + row.email}>{row.email}</a></td><td>{row.phone}</td>
              <td>{row.market}</td><td>{row.locationName || "No store"}</td>
              <td>{[row.city, row.region, row.country].filter(Boolean).join(", ") || "Unknown"}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {!data.rows.length && <p>No matching restock requests.</p>}
        {data.total > 50 && <div className="actions">
          <button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {Math.ceil(data.total / 50)}</span>
          <button disabled={page * 50 >= data.total} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </section>}
  </>;
}
