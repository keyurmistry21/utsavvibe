"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type Order } from "@/lib/api";
import { OrderPrintDocument, type ShipFromAddress } from "@/components/admin/Label";

export default function BulkOrderPrintPage() {
  const [result, setResult] = useState<{ orders: Order[]; from: ShipFromAddress; unavailable: number; slip: boolean } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams(window.location.search);
    const ids = [...new Set((params.get("ids") ?? "").split(",").filter((id) => /^[a-zA-Z0-9_-]{1,100}$/.test(id)))].slice(0, 200);
    const load = async () => {
      if (!ids.length) throw new Error("Select orders before printing.");
      const from = await api<ShipFromAddress>("/settings/ship-from", { signal: controller.signal, toast: false });
      const orders: Order[] = [];
      for (let i = 0; i < ids.length && !controller.signal.aborted; i += 5) {
        const batch = await Promise.allSettled(ids.slice(i, i + 5).map((id) => api<Order>(`/orders/${id}`, { signal: controller.signal, toast: false })));
        for (const order of batch) if (order.status === "fulfilled" && order.value.status !== "draft") orders.push(order.value);
      }
      if (!controller.signal.aborted) setResult({ orders, from, unavailable: ids.length - orders.length, slip: params.get("type") === "slip" });
    };
    void load().catch((error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, []);

  return <>
    <div className="pagehead noprint">
      <h2>{result?.slip ? "Packing slips" : "Shipping labels"}</h2>
      <div className="actions">
        <Link href="/admin/orders" className="btn-link">Back to orders</Link>
        <button className="primary" disabled={!result?.orders.length} onClick={() => window.print()}>Print</button>
      </div>
    </div>
    {error && <div className="error noprint" role="alert">{error}</div>}
    {!result && !error && <p className="noprint">Loading orders...</p>}
    {result && <>
      {!!result.unavailable && <p className="noprint muted">{result.unavailable} selected orders were unavailable for printing.</p>}
      {!result.from.line1 && <p className="error noprint">Set the sender address under Settings → Locations.</p>}
      {result.orders.map((order) => <div className="bulk-print-document" key={order.id}>
        <OrderPrintDocument order={order} from={result.from} slip={result.slip} />
      </div>)}
    </>}
  </>;
}
