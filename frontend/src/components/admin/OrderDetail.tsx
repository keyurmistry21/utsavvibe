"use client";

import { DraftAdvance } from "./DraftAdvance";
import { orderSource } from "../../../../shared/orderSearchFilters";
import { useCan } from "@/lib/perms";
import { toast } from "@/lib/toast";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, money, type Order, type Product } from "@/lib/api";
import { carriers, trackingUrl } from "@/lib/carriers";
import { Badge, useApi } from "./hooks";
import { OrderEmails } from "./OrderEmails";
import { OrderWhatsAppDialog } from "./OrderWhatsAppDialog";
import { MarketLocationFields } from "./MarketLocationFields";
import { OrderTimeline } from "./OrderTimeline";
import { OrderWorkflow } from "./OrderWorkflow";
import { PickupBookingLink } from "./PickupBookingLink";
import { NoticeModal, type NoticeOrder } from "./NoticeModal";
import { ShippingLabel } from "./ShippingLabel";
import { RefundCard } from "./RefundCard";
import { External } from "../Icons";
import { Select } from "../Select";
import { ProductPicker } from "./ProductPicker";

function OrderStoreLocation({ order, onSaved }: { order: Order; onSaved: () => Promise<unknown> }) {
  const { data: locations, error } = useApi<{ id: string; name: string }[]>(`/orders/locations?marketId=${encodeURIComponent(order.market.id)}`);
  const [locationId, setLocationId] = useState(order.locationId ?? "");
  const currentLocationId = order.locationId ?? null;
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const save = async () => {
    setSaving(true);
    setSaveError("");
    try {
      await api(`/orders/${order.id}/location`, {
        method: "PATCH", json: { locationId, previousLocationId: currentLocationId }, toast: false,
      });
      await onSaved();
    } catch (error) {
      setSaveError((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const locationOptions = locations ?? [];
  const savedLocation = currentLocationId && !locationOptions.some(({ id }) => id === currentLocationId)
    ? { id: currentLocationId, name: order.locationName ?? "Saved store location" } : null;

  return <div className="card">
    <MarketLocationFields
      markets={[order.market]} marketId={order.market.id}
      marketHint="Sets currency, tax and shipping."
      locations={savedLocation ? [savedLocation, ...locationOptions] : locationOptions}
      locationId={locationId} onLocationChange={!saving && locationOptions.length ? setLocationId : undefined}
      locationPlaceholder={locationOptions.length ? "Unassigned" : locations ? "No locations available" : "Loading locations"}
      locationError={error || saveError}
    />
    <button disabled={saving || !locationId || locationId === currentLocationId} onClick={save}>
      {saving ? "Saving..." : currentLocationId ? "Save location" : "Assign location"}
    </button>
  </div>;
}

export function OrderDetail({ id }: { id: string }) {
  const router = useRouter();
  const { can, user } = useCan();
  const [o, setO] = useState<Order | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [ship, setShip] = useState({ carrier: "", trackingNumber: "", weight: "" });
  const [shipSaved, setShipSaved] = useState({ carrier: "", trackingNumber: "", weight: "" }); // as last loaded, for Discard
  const shipDirty = JSON.stringify(ship) !== JSON.stringify(shipSaved);
  const [payMethod, setPayMethod] = useState("bank_transfer");
  const [notify, setNotify] = useState(true);
  const [emailTick, setEmailTick] = useState(0);
  const [pickupBusy, setPickupBusy] = useState(false);
  const [fulfilmentBusy, setFulfilmentBusy] = useState(false);
  const trackingInput = useRef<HTMLInputElement>(null);
  const [pickupNotice, setPickupNotice] = useState<NoticeOrder | null>(null);
  const [whatsAppOpen, setWhatsAppOpen] = useState(false);
  const [picker, setPicker] = useState<Product[] | null>(null); // catalog while the "Add product" dialog is open

  const load = (preserveTracking = false) =>
    api<Order>(`/orders/${id}`).then((x) => {
      setO(x);
      if (preserveTracking) return;
      const sh = { carrier: x.carrier ?? "", trackingNumber: x.trackingNumber ?? "", weight: (() => { const w = x.packageWeightG ?? x.items.reduce((t, i) => t + i.weightG * i.quantity, 0); return w ? String(w) : ""; })() };
      setShip(sh); setShipSaved(sh);
    }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [id]);

  const run = async (fn: () => Promise<unknown>, ok = "", preserveTracking = false) => {
    setErr(""); setMsg("");
    try { await fn(); if (ok) setMsg(ok); await load(preserveTracking); setEmailTick((t) => t + 1); } catch (e) { setErr((e as Error).message); }
  };
  const patch = (body: object, ok?: string) => run(() => api(`/orders/${id}`, { method: "PATCH", json: body }), ok);
  const reloadOrderActivity = () => {
    void load(true);
    setEmailTick((tick) => tick + 1);
  };

  const changeFulfilment = async (action: "delivered" | "cancel_fulfilment") => {
    if (action === "cancel_fulfilment" &&
      !confirm("Return this order to unfulfilled? Tracking, labels, and payment will stay on the order.")) return;
    if (action === "delivered" && o?.status === "open" &&
      !confirm(o.riskLevel === "high"
        ? "This order is flagged high risk. Mark it as fulfilled and delivered?"
        : "This order is still open. Mark it as fulfilled and delivered?")) return;
    setFulfilmentBusy(true);
    await run(() => api(`/orders/${id}/activity`, {
      method: "POST", json: { action, expectedStatus: o?.status }, toast: false,
    }), action === "delivered" ? "Marked as delivered" : "Fulfilment cancelled", true);
    setFulfilmentBusy(false);
  };

  const setPickupReady = async (ready: boolean) => {
    setPickupBusy(true);
    await run(() => api(`/orders/${id}/pickup`, { method: "PATCH", json: { ready }, toast: false }),
      ready ? "Order marked ready for pickup." : "Pickup readiness cleared.");
    setPickupBusy(false);
  };

  const openPickupEmail = async (order: NoticeOrder) => {
    setPickupBusy(true);
    setErr("");
    try {
      const sent = await api<Record<string, Record<string, string>>>(`/orders/notices?ids=${id}`);
      setPickupNotice({ ...order, sent: sent[id] });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setPickupBusy(false);
    }
  };

  if (!o) return err ? <div className="error">{err}</div> : <p>Loading…</p>;
  const addr = o.shippingAddress as Record<string, string>;
  const region = o.market.regions?.find((r) => r.code === addr.region)?.name ?? addr.region;
  const isDraft = o.status === "draft";
  const paid = o.paymentStatus === "paid";
  const amountPaid = o.manualPaidAmount ?? 0;
  const canManage = can("orders.manage");
  const fulfilled = o.status === "fulfilled";
  const showFulfilmentActions = o.status === "open" || fulfilled;
  const activeOpen = o.status === "open" && !o.archivedAt;
  const deliveryDisabledReason = !canManage ? "You need permission to manage orders"
    : o.fulfillmentStatus === "delivered" ? "Order already marked as delivered"
    : !fulfilled && o.archivedAt ? "Unarchive the order before fulfilling it"
    : !fulfilled && !paid ? "Collect payment before marking this order as delivered"
    : undefined;
  const pickupAvailable = activeOpen && o.items.some((item) => item.physical);
  const pickupReady = pickupAvailable ? o.pickupReadyAt : null;
  const noticeOrder = { id, number: o.number, email: o.customer?.email ?? null };
  const editable = activeOpen && o.paymentStatus === "pending" && !(o.manualPaidAmount ?? 0) && can("orders.manage"); // add or remove products until it is paid
  const shipBody = () => ({
    carrier: ship.carrier || null,
    trackingNumber: ship.trackingNumber || null,
    trackingUrl: trackingUrl(ship.carrier, ship.trackingNumber),
    packageWeightG: ship.weight ? parseInt(ship.weight) : null,
  });

  return (
    <>
      <div className="pagehead">
        <div>
          <h2 style={{ display: "inline", marginRight: 12 }}>#{o.number}</h2>
          <Badge value={o.orderStatus ?? o.status} /> <Badge value={o.fulfillmentStatus ?? o.displayStatus ?? o.status} /> <Badge value={o.displayPaymentStatus ?? o.paymentStatus} />
          <div className="muted">{new Date(o.createdAt).toLocaleString()} · {o.market.name}{o.paymentMethod ? ` · ${paid ? "paid by " : ""}${o.paymentMethod.replace("_", " ")}` : ""}</div>
          <div className="muted"><b>Order source</b> {orderSource(o, user?.id)}</div>
          <div className="muted"><b>Store location</b> {o.locationName ?? "Unassigned"}</div>
        </div>
        <span className="headtools">
          {!isDraft && canManage && <button onClick={() => setWhatsAppOpen(true)}>WhatsApp reminder</button>}
          {isDraft && (can("orders.manage") || can("orders.create")) &&
            <Link href={`/admin/orders/${id}/edit`} className="btn-link primary">Edit draft</Link>}
          {!isDraft && can("orders.manage") && <button onClick={() => run(() => api(`/orders/${id}/archive`, { method: "PATCH", json: { archived: !o.archivedAt } }))}>
            {o.archivedAt ? "Unarchive order" : "Archive order"}
          </button>}
          <Link href={isDraft ? "/admin/orders?status=draft" : "/admin/orders"} className="btn-link">{isDraft ? "Back to drafts" : "Back to orders"}</Link>
        </span>
      </div>
      {err && <div className="error">{err}</div>}
      {msg && <div className="okmsg">{msg}</div>}
      {!isDraft && (o.riskLevel === "high" || o.riskLevel === "medium") && (
        <div className={o.riskLevel === "high" ? "error" : "warnmsg"} role="alert" style={o.riskLevel === "medium" ? { background: "#fff8e6", border: "1px solid #f3d99a", color: "#6b4a00", borderRadius: 8, padding: "8px 12px", margin: "8px 0" } : undefined}>
          <b>{o.riskLevel === "high" ? "High fraud risk" : "Possible fraud risk"}.</b> Hold shipping until you've checked this order.
          {o.riskNote && <div style={{ marginTop: 4 }}>{o.riskNote}</div>}
        </div>
      )}

      <div className="cols">
        <div>
          <div className="card order-items-card">
            <div className="cardhead">
              <div className="order-fulfilment-heading">
                <h3>Items</h3>
                {showFulfilmentActions && <Badge value={o.fulfillmentStatus ?? o.status} />}
              </div>
              {showFulfilmentActions && <div className="order-fulfilment-actions" role="group" aria-label="Fulfilment actions">
                <Select className="order-fulfilment-menu" value="" fallbackLabel="More actions"
                  aria-label="More fulfilment actions" disabled={fulfilmentBusy}
                  onChange={(event) => {
                    if (event.target.value === "slip") {
                      window.open(`/admin/orders/${id}/label?type=slip`, "_blank", "noopener,noreferrer");
                    } else void changeFulfilment("cancel_fulfilment");
                  }}>
                  <option value="slip">Print packing slip</option>
                  {canManage && fulfilled && <option value="cancel">Cancel fulfilment</option>}
                </Select>
                <span title={deliveryDisabledReason}>
                  <button disabled={fulfilmentBusy || !!deliveryDisabledReason}
                    onClick={() => void changeFulfilment("delivered")}>Mark as delivered</button>
                </span>
                {canManage && <button className="primary" onClick={() => {
                  trackingInput.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                  trackingInput.current?.focus({ preventScroll: true });
                }}>{o.trackingNumber ? "Edit tracking" : "Add tracking"}</button>}
              </div>}
            </div>
            {fulfilled && (o.shippedAt || o.locationName) && <p className="muted order-fulfilment-summary">
              {o.shippedAt && <span>Fulfilled {new Date(o.shippedAt).toLocaleDateString()}</span>}
              {o.locationName && <span>{o.locationName}</span>}
            </p>}
            <div className="order-items-lines">
              <table>
                <tbody>
                  {o.items.map((i) => <tr key={i.id}><td>{i.title}{!!i.fulfilledQuantity && o.status !== "fulfilled" && <div className="muted">{i.fulfilledQuantity} of {i.quantity} fulfilled</div>}</td><td>{money(i.unitPrice, o.currency)} × {i.quantity}</td><td style={{ textAlign: "right" }}>{money(i.unitPrice * i.quantity, o.currency)}</td>{editable && <td style={{ textAlign: "right", width: 1 }}>{o.items.length > 1 && <button className="btn-link" onClick={() => confirm(`Remove ${i.title} from this order?`) && run(() => api(`/orders/${id}/items/${i.id}`, { method: "DELETE" }), "Item removed")}>Remove</button>}</td>}</tr>)}
                </tbody>
              </table>
            </div>
            {editable && <p style={{ marginTop: 8 }}><button onClick={() => api<Product[]>("/products").then(setPicker).catch((e) => setErr(e.message))}>Add product</button></p>}
            {picker && <ProductPicker products={picker} market={o.market} inOrder={new Set(o.items.map((i) => i.variantId).filter(Boolean) as string[])} onClose={() => setPicker(null)} onAdd={(items) => { setPicker(null); run(async () => { for (const it of items) await api(`/orders/${id}/items`, { method: "POST", json: { variantId: it.variantId, quantity: 1 } }); }, `${items.length} product${items.length > 1 ? "s" : ""} added`); }} />}
            <div className="totals">
              <div><span>Subtotal</span><span>{money(o.subtotal, o.currency)}</span></div>
              {o.discount > 0 && <div><span>Discount{o.discountNote ? ` (${o.discountNote})` : ""}</span><span>−{money(o.discount, o.currency)}</span></div>}
              <div><span>Shipping</span><span>{o.shipping ? money(o.shipping, o.currency) : "Free"}</span></div>
              {o.taxBreakdown?.length ? o.taxBreakdown.map((t) => <div key={t.name}><span>{t.name}{o.market.taxInclusive ? " (included)" : ""}{region ? ` · ${region}` : ""}</span><span>{money(t.amount, o.currency)}</span></div>) : <div><span>{o.market.taxInclusive ? "Tax (included)" : "Tax"}{region ? ` · ${region}` : ""}</span><span>{money(o.tax, o.currency)}</span></div>}
              <div className="grand"><span>Total</span><span>{money(o.total, o.currency)}</span></div>
              {o.paymentStatus === "pending" && o.status !== "cancelled" && amountPaid > 0 && amountPaid < o.total && (
                <>
                  <div><span>Amount paid</span><span>{money(amountPaid, o.currency)}</span></div>
                  <div><strong>Balance due</strong><strong>{money(o.total - amountPaid, o.currency)}</strong></div>
                </>
              )}
              {!!o.giftCardAmount && <div><span>Paid by gift card</span><span>{money(o.giftCardAmount, o.currency)}</span></div>}
            </div>
          </div>

          {activeOpen && can("orders.manage") && <OrderWorkflow order={o} onSaved={() => { void load(true); }} />}

          {pickupAvailable && <section className="card">
            <h3>Pickup</h3>
            <p className="muted">{pickupReady ? `Ready since ${new Date(pickupReady).toLocaleString()}` : "Mark the order ready when the items are packed for pickup."}</p>
            {can("orders.manage") && <div className="actions">
              <button className={pickupReady ? undefined : "primary"} disabled={pickupBusy} onClick={() => setPickupReady(!pickupReady)}>
                {pickupReady ? "Clear pickup readiness" : "Mark ready for pickup"}
              </button>
              {pickupReady && <button disabled={pickupBusy || !noticeOrder.email} title={noticeOrder.email ? undefined : "This order has no customer email address"}
                onClick={() => openPickupEmail(noticeOrder)}>Send pickup email</button>}
            </div>}
            {canManage && !o.shippedAt && <PickupBookingLink key={o.id + ":" + o.locationId} orderId={o.id} hasLocation={!!o.locationId} />}
          </section>}

          {isDraft ? (
            <div className="card">
              <h3>Collect payment</h3>
              <DraftAdvance key={o.id + o.locationId} total={o.total} currency={o.currency} market={o.market.code}
                locationId={o.locationId ?? undefined} email={o.customer?.email} hasLink={!!o.paymentLinkUrl}
                submit={advance => run(() => api(`/drafts/${id}/advance`, { method: "POST", json: advance }), "Advance recorded. Order created.")} />
              <p className="muted">Send the customer a Stripe payment link, or record a payment you took yourself. Recording an advance creates a partially paid order.</p>
              <div className="actions" style={{ marginTop: 18 }}>
                <button className="primary" onClick={() => run(() => api(`/drafts/${id}/payment-link`, { method: "POST" }), "Payment link created. It expires in 24 hours.")}>
                  {o.paymentLinkUrl ? "Create a new payment link" : "Create payment link"}
                </button>
                <div className="actions">
                  <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} style={{ width: 150 }}>
                    <option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="other">Other</option>
                  </Select>
                  <button onClick={() => confirm("Mark as paid? This takes stock and creates the order.") && run(() => api(`/drafts/${id}/mark-paid`, { method: "POST", json: { method: payMethod, notify: notify && !!o.customer?.email } }), notify && o.customer?.email ? "Order created. Confirmation emailed." : "Order created.")}>Mark as paid</button>
                </div>
                <button onClick={() => confirm("Create the order with payment pending? This takes stock. You can take payment later.") && run(() => api(`/drafts/${id}/create-order`, { method: "POST", json: { notify: notify && !!o.customer?.email } }), "Order created. Payment is pending.")}>Create order, payment pending</button>
              </div>
              {!!o.customer?.email && (
                <label className="check"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />Email an order confirmation to {o.customer.email} when marked as paid</label>
              )}
              {o.paymentLinkUrl && (
                <div className="field" style={{ marginTop: 12 }}>
                  <label>Payment link</label>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input readOnly value={o.paymentLinkUrl} onFocus={(e) => e.target.select()} />
                    <button onClick={() => navigator.clipboard.writeText(o.paymentLinkUrl!).then(() => setMsg("Link copied"))}>Copy</button>
                    <button className="primary" disabled={!o.customer?.email} title={o.customer?.email ? "" : "Add a customer email first"} onClick={() => run(() => api(`/drafts/${id}/email-payment-link`, { method: "POST" }), `Payment link emailed to ${o.customer?.email}`)}>Email to customer</button>
                  </div>
                </div>
              )}
              <p style={{ marginTop: 12 }}>
                {(can("orders.manage") || can("orders.create")) &&
                  <Link href={`/admin/orders/${id}/edit`} className="btn-link">Edit draft</Link>}{" "}
                <button onClick={() => confirm("Delete this draft?") && run(async () => { await api(`/drafts/${id}`, { method: "DELETE" }); router.push("/admin/orders?status=draft"); })}>Delete draft</button>
              </p>
            </div>
          ) : (
            <div className="card">
              <h3>Shipping &amp; tracking</h3>
              <div className="row">
                <div className="field"><label>Carrier</label>
                  <Select value={ship.carrier} onChange={(e) => setShip({ ...ship, carrier: e.target.value })}>
                    <option value="">Select…</option>{carriers.map((c) => <option key={c.name}>{c.name}</option>)}
                  </Select>
                </div>
                <div className="field"><label htmlFor="order-tracking-number">Tracking number</label><input id="order-tracking-number" ref={trackingInput} value={ship.trackingNumber} onChange={(e) => setShip({ ...ship, trackingNumber: e.target.value })} /></div>
                <div className="field"><label>Package weight (g)</label><input type="number" min={0} value={ship.weight} onChange={(e) => setShip({ ...ship, weight: e.target.value })} /></div>
              </div>
              {o.trackingNumber && trackingUrl(o.carrier, o.trackingNumber) && <p><a className="lnk" href={trackingUrl(o.carrier, o.trackingNumber)!} target="_blank" rel="noreferrer">Track package<External /></a></p>}
              {!can("orders.manage") && <p className="muted">You can view this order. Ask a manager to fulfil or change it.</p>}
              <div className="actions" style={can("orders.manage") ? undefined : { display: "none" }}>
                <button onClick={() => patch(shipBody(), "Tracking saved")}>Save tracking</button>{shipDirty && <button onClick={() => { if (confirm("Discard your changes to the shipping details?")) { setShip(shipSaved); toast.info("Changes discarded"); } }} style={{ marginLeft: 8 }}>Discard</button>}
                <Link className="btn-link" href={`/admin/orders/${id}/label`} target="_blank">Print shipping label</Link>
                <Link className="btn-link" href={`/admin/orders/${id}/label?type=slip`} target="_blank">Print packing slip</Link>
                {activeOpen && <button className="primary" disabled={!paid} title={paid ? "" : "Order is not paid"} onClick={() => { if (o.riskLevel === "high" && !confirm("This order is flagged HIGH fraud risk. Ship it anyway?")) return; patch({ ...shipBody(), status: "fulfilled" }, "Marked as fulfilled"); }}>Mark as fulfilled</button>}
                {o.status === "fulfilled" && !o.archivedAt && <button onClick={() => patch({ status: "open" }, "Marked as unfulfilled")}>Mark unfulfilled</button>}
                {activeOpen && can("orders.cancel") && <button onClick={() => confirm("Cancel this order? Refunds are done in Stripe.") && patch({ status: "cancelled" })}>Cancel order</button>}
              </div>
              {activeOpen && o.paymentStatus === "pending" && can("orders.manage") && (
                <div className="actions" style={{ marginTop: 10 }}>
                  <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} style={{ width: 150 }}>
                    <option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="other">Other</option>
                  </Select>
                  <button className="primary" onClick={() => confirm("Mark this order as paid?") && run(() => api(`/orders/${id}/mark-paid`, { method: "POST", json: { method: payMethod, notify: false } }), "Marked as paid")}>Mark as paid</button>
                </div>
              )}
              {o.shippedAt && <p className="muted">Fulfilled {new Date(o.shippedAt).toLocaleString()}</p>}
            </div>
          )}

          {!isDraft && paid && !o.archivedAt && o.status !== "cancelled" && o.items.some((i) => i.physical) && <ShippingLabel orderId={id} weightG={ship.weight} tick={emailTick} onChanged={(m) => run(async () => {}, m)} />}

          {!isDraft && can("orders.refund") && <RefundCard order={o} onDone={() => run(async () => {}, "Refund recorded")} />}

          {pickupNotice && <NoticeModal orders={[pickupNotice]} initialType="pickup_ready" onClose={() => setPickupNotice(null)}
            onDone={reloadOrderActivity} />}

          <OrderEmails order={noticeOrder} paid={paid} draft={isDraft} tick={emailTick} onChanged={reloadOrderActivity} />
        </div>

        <aside>
          {pickupAvailable && can("orders.manage") ? (
            <OrderStoreLocation key={`${o.id}:${o.locationId ?? ""}`} order={o} onSaved={async () => {
              setMsg("Store location saved.");
              await load(true);
              setEmailTick((tick) => tick + 1);
            }} />
          ) : (
            <div className="card">
              <MarketLocationFields
                markets={[o.market]} marketId={o.market.id}
                marketHint="Sets currency, tax and shipping."
                locations={o.locationName ? [{ id: o.locationId ?? o.locationName, name: o.locationName }] : []}
                locationId={o.locationName ? o.locationId ?? o.locationName : ""} locationPlaceholder="Unassigned"
              />
              {isDraft && (can("orders.manage") || can("orders.create")) &&
                <Link href={`/admin/orders/${id}/edit`} className="btn-link">Edit draft</Link>}
            </div>
          )}
          <div className="card">
            <h3>Customer</h3>
            <div>{o.customer?.name}</div>
            <div className="muted">{o.customer?.email}</div>
            {o.customer?.phone && <div className="muted">{o.customer.phone}</div>}
          </div>
          <div className="card">
            <h3>Ship to</h3>
            <div>{o.shippingName}</div>
            <div>{addr.line1}</div>{addr.line2 && <div>{addr.line2}</div>}
            <div>{addr.city}{region ? `, ${region}` : ""} {addr.postcode}</div>
            <div className="muted">{addr.country}</div>
          </div>
          <div className="card">
            <h3>Notes &amp; tags</h3>
            <div className="field"><label>Tags (comma separated)</label>
              <input defaultValue={o.tags.join(", ")} onBlur={(e) => patch({ tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })} disabled={isDraft} />
            </div>
            <div className="field"><label>Internal notes</label>
              <textarea rows={3} defaultValue={o.notes} onBlur={(e) => patch({ notes: e.target.value })} disabled={isDraft} />
            </div>
            {isDraft && <p className="muted">Edit notes and tags in the draft editor.</p>}
          </div>
        </aside>
      </div>
      <OrderTimeline key={id} orderId={id} tick={emailTick} />
      {whatsAppOpen && <OrderWhatsAppDialog orders={[o]} onClose={() => setWhatsAppOpen(false)} />}
    </>
  );
}
