"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { money, type Order } from "@/lib/api";
import { useCan } from "@/lib/perms";
import { useAdminMarket } from "@/lib/adminMarket";
import { useAdminLocation } from "@/lib/adminLocation";
import { today, ymd } from "@/lib/dates";
import { Select } from "../Select";
import { Badge, TagList, useApi } from "./hooks";
import { NoticeModal, type NoticeOrder } from "./NoticeModal";
import { DateRangePicker } from "./DateRangePicker";
import { OrderSearch } from "./OrderSearch";
import { OrderBulkActions } from "./OrderBulkActions";
import { OrderWhatsAppDialog } from "./OrderWhatsAppDialog";
import { orderChannel, orderFilterParams, orderSearchFields, type OrderFilter, type OrderFilters } from "../../../../shared/orderSearchFilters";
import { CompactListSort, ListSortHeading, type ListSort } from "./ListSort";

const views = [
  { id: "all", label: "All", orderState: "", fulfillment: "", payment: "" },
  { id: "unfulfilled", label: "Unfulfilled", orderState: "", fulfillment: "incomplete", payment: "" },
  { id: "unpaid", label: "Unpaid", orderState: "", fulfillment: "", payment: "outstanding" },
  { id: "open", label: "Open", orderState: "open", fulfillment: "", payment: "" },
  { id: "archived", label: "Archived", orderState: "archived", fulfillment: "", payment: "" },
] as const;
const periods = [["all", "Any date"], ["today", "Today"], ["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"], ["year", "This year"], ["custom", "Custom"]] as const;
const ringCircumference = 2 * Math.PI * 48;
const orderSorts = [["date", "Date"], ["number", "Order ID"], ["payment", "Payment status"], ["fulfillment", "Fulfilment status"], ["status", "Order status"], ["total", "Total by currency"]] as const;
type OrderSort = (typeof orderSorts)[number][0];
const include = (value: string): OrderFilter | undefined => value ? { operator: "is", values: [value] } : undefined;
const singleValue = (filter?: OrderFilter) =>
  !filter ? "" : filter.operator === "is" && filter.values.length === 1 ? filter.values[0] : null;

const noticeChips = [
  { id: "order_reminder", label: "Reminded" },
  { id: "pickup_ready", label: "Pickup mail" },
  { id: "pickup_booking_invitation", label: "Booking invite" },
  { id: "pickup_booking_confirmation", label: "Booking confirmed" },
  { id: "order_delivered", label: "Delivered mail" },
  { id: "invoice", label: "Invoiced" },
];

export function Orders() {
  const [filters, setFilters] = useState<OrderFilters>({});
  const orderState = singleValue(filters.orderState);
  const fulfillment = singleValue(filters.fulfillment);
  const payment = singleValue(filters.payment);
  const [range, setRange] = useState("all");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<ListSort<OrderSort>>({ sort: "date", dir: "desc" });
  const [custom, setCustom] = useState({ from: ymd(new Date(Date.now() - 29 * 864e5)), to: today() });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [showSelected, setShowSelected] = useState(false);
  const clearSelection = () => { setSel(new Set()); setShowSelected(false); };
  const [notice, setNotice] = useState<NoticeOrder[] | null>(null);
  const [whatsAppOrders, setWhatsAppOrders] = useState<Order[] | null>(null);
  const { can } = useCan();
  const { market } = useAdminMarket();
  const { location } = useAdminLocation();

  const view = views.find((item) => item.orderState === orderState && item.fulfillment === fulfillment && item.payment === payment)?.id ?? "filtered";
  const selectView = (id: string) => {
    const next = views.find((item) => item.id === id);
    if (!next) return;
    setFilters((current) => ({
      ...current, orderState: include(next.orderState), fulfillment: include(next.fulfillment), payment: include(next.payment),
    }));
    clearSelection();
  };
  useEffect(() => {
    const previousStatus = new URLSearchParams(window.location.search).get("status");
    if (previousStatus === "fulfilled" || previousStatus === "ready_for_pickup") setFilters({ fulfillment: include(previousStatus) });
    else if (previousStatus && orderSearchFields.orderState.options.some(([key]) => key === previousStatus)) {
      setFilters({ orderState: include(previousStatus) });
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  const period = (() => {
    if (range === "all") return {};
    if (range === "custom") return custom;
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    if (range === "7d") from.setDate(from.getDate() - 6);
    if (range === "30d") from.setDate(from.getDate() - 29);
    if (range === "90d") from.setDate(from.getDate() - 89);
    if (range === "year") from.setMonth(0, 1);
    return { from: ymd(from), to: today() };
  })();

  const scope = { ...(market ? { market } : {}), ...(location ? { location } : {}) };
  const filterQuery = new URLSearchParams({
    ...sort, ...period, ...scope, ...orderFilterParams(filters), ...(search ? { q: search } : {}),
  }).toString();
  const { data, error, reload } = useApi<Order[]>(`/orders?${filterQuery}`);
  const { data: stats, reload: reloadStats } = useApi<{
    orders: number; items: number; fulfilled: number; toFulfil: number; money: { currency: string; sales: number; refunds: number }[];
  }>(`/orders/stats/summary?${new URLSearchParams({ range, ...period, ...scope, ...orderFilterParams({ channel: filters.channel }) })}`);
  const canEmail = can("orders.manage") && orderState !== "draft";

  useEffect(() => {
    const refresh = () => { reload(); reloadStats(); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [reload, reloadStats]);

  const ids = (data ?? []).map(({ id }) => id).join(",");
  const { data: sent, reload: reloadSent } = useApi<Record<string, Record<string, string>>>(`/orders/notices?ids=${ids}`);
  const noticeOrder = (o: Order): NoticeOrder => ({ id: o.id, number: o.number, email: o.customer?.email ?? null, sent: sent?.[o.id] });
  const eligible = (data ?? []).filter(({ status }) => status !== "draft");
  const picked = eligible.filter(({ id }) => sel.has(id));
  const allOn = eligible.length > 0 && picked.length === eligible.length;
  const toggleAllOrders = () => allOn ? clearSelection() : setSel(new Set(eligible.map(({ id }) => id)));
  const visibleOrders = showSelected && picked.length ? picked : data;
  const refreshOrders = () => { reload(); reloadStats(); reloadSent(); };
  const paidOpen = fulfillment === "incomplete" && payment === "paid";
  const orderCount = stats?.orders ?? 0;
  const fulfilledCount = stats?.fulfilled ?? 0;
  const toFulfilCount = stats?.toFulfil ?? 0;
  const otherCount = Math.max(0, orderCount - fulfilledCount - toFulfilCount);
  let offset = 0;
  const ringSegments = ([["ok", fulfilledCount], ["low", toFulfilCount], ["arch", otherCount]] as const)
    .filter(([, count]) => count > 0)
    .map(([tone, count]) => {
      const length = count / Math.max(1, orderCount) * ringCircumference;
      const segment = { tone, length: Math.max(0, length - 3), offset };
      offset += length;
      return segment;
    });
  const refunds = stats?.money.filter(({ refunds }) => refunds > 0);

  return <>
    <div className="pagehead">
      <h2>Orders</h2>
      <span className="headtools">
        {can("orders.export") && <a className="btn-link" href={`/api/admin/orders/export.csv?${filterQuery}`} download>Export CSV</a>}
        {can("orders.create") && <Link href="/admin/orders/new" className="btn-link primary">Create order</Link>}
      </span>
    </div>

    <div className="iv">
      <section className="iv-hero od-hero" aria-label="Sales summary">
        <div className="od-range" role="group" aria-label="Period">
          {periods.map(([key, label]) => <button key={key} className={range === key ? "on" : ""}
            aria-pressed={range === key} onClick={() => { setRange(key); clearSelection(); }}>{label}</button>)}
        </div>
        {range === "custom" && <div className="od-custom">
          <DateRangePicker from={custom.from} to={custom.to} onChange={(from, to) => { setCustom({ from, to }); clearSelection(); }} />
        </div>}
        <div className="iv-ring" role="img" aria-label={`${orderCount} orders, ${fulfilledCount} fulfilled, ${toFulfilCount} paid and awaiting fulfilment`}>
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r="48" className="iv-ring-bg" />
            {ringSegments.map(({ tone, length, offset }) => <circle key={tone} cx="60" cy="60" r="48" className={`iv-ring-seg ${tone}`}
              strokeDasharray={`${length} ${ringCircumference - length}`} strokeDashoffset={-offset} />)}
          </svg>
          <div className="iv-ring-mid"><b>{stats?.orders ?? "–"}</b><span>orders</span></div>
        </div>
        <div className="iv-stats od-stats">
          <div className="iv-stat ok"><i /><b className="od-money">{stats?.money.length
            ? stats.money.map(({ currency, sales }) => <span key={currency}>{money(sales, currency)}</span>)
            : stats ? "0" : "–"}</b><span>Sales</span></div>
          <button className={`iv-stat low ${paidOpen ? "on" : ""}`} aria-pressed={paidOpen} onClick={() => {
            selectView(paidOpen ? "all" : "unfulfilled");
            if (!paidOpen) setFilters((current) => ({ ...current, payment: include("paid") }));
          }}><i /><b>{stats?.toFulfil ?? "–"}</b><span>Paid, to fulfil</span></button>
          <button className={`iv-stat ok ${fulfillment === "fulfilled" ? "on" : ""}`} aria-pressed={fulfillment === "fulfilled"} onClick={() => {
            const next = fulfillment === "fulfilled" ? "" : "fulfilled";
            selectView("all");
            setFilters((current) => ({ ...current, fulfillment: include(next) }));
          }}><i /><b>{stats?.fulfilled ?? "–"}</b><span>Fulfilled</span></button>
          <div className="iv-stat arch"><i /><b>{stats?.items ?? "–"}</b><span>Items ordered</span></div>
          <div className="iv-stat out"><i /><b className="od-money">{refunds?.length
            ? refunds.map(({ currency, refunds }) => <span key={currency}>{money(refunds, currency)}</span>)
            : stats ? "0" : "–"}</b><span>Sales reversals</span></div>
        </div>
      </section>
    </div>

    <div className="order-toolbar" role="search" aria-label="Search and filter orders">
      <Select className="order-view-select" aria-label="Order view" value={view} fallbackLabel="Filtered"
        onChange={(e) => selectView(e.target.value)}>
        {views.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </Select>
      <OrderSearch query={query} filters={filters}
        onQueryChange={(value) => { setQuery(value); clearSelection(); }}
        onFilterChange={(key, filter) => { setFilters((current) => ({ ...current, [key]: filter })); clearSelection(); }}
        onClear={() => { setFilters({}); setQuery(""); setSearch(""); clearSelection(); }} />
    </div>

    {error && <div className="error">{error}</div>}

    {canEmail && <OrderBulkActions orders={picked} allSelected={allOn}
      toggleAll={toggleAllOrders}
      showSelected={showSelected} onShowSelected={setShowSelected}
      onEmail={() => setNotice(picked.map(noticeOrder))}
      onWhatsApp={() => setWhatsAppOrders(picked)}
      onClear={clearSelection} onDone={refreshOrders}
    />}

    <div className={`pl-list labelled-admin-list orders-list${canEmail ? " has-email-actions" : ""}`}>
      {!!data?.length && <>
        <CompactListSort options={orderSorts} value={sort} onChange={setSort} />
        <div className={`admin-list-head order-list-columns ${canEmail ? "has-chk" : ""}`}>
          <span className="list-sort-fields">
            {canEmail && !!eligible.length && <input className="order-select-all" type="checkbox" aria-label="Select all listed orders"
              checked={allOn} onChange={toggleAllOrders} />}
            <ListSortHeading label="Order ID" sort="number" value={sort} onChange={setSort} />
            <ListSortHeading label="Date" sort="date" value={sort} onChange={setSort} />
          </span>
          <span>Customer</span><span>Channel</span><span>Market / location / tags</span>
          <ListSortHeading label="Payment status" sort="payment" value={sort} onChange={setSort} />
          <ListSortHeading label="Fulfilment status" sort="fulfillment" value={sort} onChange={setSort} />
          <ListSortHeading label="Order status" sort="status" value={sort} onChange={setSort} />
          <ListSortHeading label="Total" sort="total" value={sort} onChange={setSort} className="list-align-end" />
        </div>
      </>}
      {visibleOrders?.map((o) => {
        const channel = orderChannel(o);
        const rowTone = o.status === "cancelled" ? "out" : o.status === "fulfilled" ? "ok" : o.status === "draft" || o.archivedAt ? "arch" : "low";
        return <div key={o.id} className={`od-wrap ${sel.has(o.id) ? "sel" : ""}`}>
          {canEmail && o.status !== "draft" && <input type="checkbox" className="od-chk" checked={sel.has(o.id)}
            onChange={() => {
              if (picked.length === 1 && sel.has(o.id)) setShowSelected(false);
              setSel((current) => {
                const next = new Set(current);
                if (next.has(o.id)) next.delete(o.id); else next.add(o.id);
                return next;
              });
            }} aria-label={`Select order #${o.number}`} />}
          <Link href={`/admin/orders/${o.id}`} className={`od-row order-list-columns ${rowTone} ${canEmail ? "has-chk" : ""}`}>
            <span className="od-num"><span className="list-field-label">Order ID / date</span><b>#{o.number}</b><small>{new Date(o.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</small></span>
            <span className="od-who"><span className="list-field-label">Customer</span>
              <b>{o.customer?.name || o.customer?.email || "No customer"}{(o.riskLevel === "high" || o.riskLevel === "medium") && <span className={`badge ${o.riskLevel === "high" ? "bad" : "warn"}`} title={o.riskNote ?? ""}>{o.riskLevel === "high" ? "High risk" : "Review"}</span>}</b>
              {o.customer?.name && o.customer.email && <small>{o.customer.email}</small>}
            </span>
            <span className="order-channel"><span className="list-field-label">Channel</span>
              <b>{channel.label}</b>
              {channel.creator && <small>Created by {channel.creator}</small>}
            </span>
            <span className="order-market"><span className="list-field-label">Market / location / tags</span><span className="od-where">
              <span className="chip">{o.market.code}</span><span className="chip">{o.locationName ?? "Unassigned"}</span><TagList tags={o.tags} />
              {noticeChips.filter(({ id }) => sent?.[o.id]?.[id]).map(({ id, label }) => <span key={id} className="nt-chip" title={new Date(sent![o.id][id]).toLocaleString()}>{label}</span>)}
            </span></span>
            <span><span className="list-field-label">Payment</span><Badge value={o.displayPaymentStatus ?? o.paymentStatus} /></span>
            <span><span className="list-field-label">Fulfilment</span><Badge value={o.fulfillmentStatus ?? o.displayStatus ?? o.status} /></span>
            <span><span className="list-field-label">Order status</span><Badge value={o.orderStatus ?? o.status} /></span>
            <span className="order-list-total"><span className="list-field-label">Total</span><span className="od-total">{money(o.total, o.currency)}</span></span>
            <svg className="iv-go" viewBox="0 0 24 24" aria-hidden><path d="M9 6l6 6-6 6" /></svg>
          </Link>
          {canEmail && o.status !== "draft" && <button className="od-email" onClick={() => setNotice([noticeOrder(o)])}
            disabled={!o.customer?.email} title={o.customer?.email ? undefined : "No customer email"}
            aria-label={`Email customer for order #${o.number}`}>Email</button>}
        </div>;
      })}
      {data && !data.length && <div className="iv-empty"><b>No matching orders</b><span>Adjust the search or filters to see more orders.</span></div>}
      {!data && !error && <div className="iv-empty"><span>Loading orders…</span></div>}
    </div>
    {notice && <NoticeModal orders={notice} onClose={() => setNotice(null)} onDone={() => { reload(); reloadSent(); }} />}
    {whatsAppOrders && <OrderWhatsAppDialog orders={whatsAppOrders} onClose={() => setWhatsAppOrders(null)} />}
  </>;
}
