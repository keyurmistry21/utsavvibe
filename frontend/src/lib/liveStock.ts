/** Live stock for one variant from the server (the page itself can be a few seconds old). available null = unlimited. */
export async function liveStock(market: string, variantId: string, quantity: number): Promise<{ ok: boolean; available: number | null } | null> {
  try {
    const r = await fetch("/api/store/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ marketCode: market.toUpperCase(), items: [{ variantId, quantity }] }) });
    if (!r.ok) return null;
    const st = ((await r.json()) as { stock?: { ok: boolean; available: number | null }[] }).stock?.[0];
    return st ? { ok: st.ok, available: st.available } : null;
  } catch { return null; } // offline: the cart and checkout check again
}
