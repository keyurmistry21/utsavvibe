import type { CartLine } from "@/components/store/cart";

/** Check the current stock and unit price before adding a variant to the cart. */
export async function liveStock(market: string, variantId: string, quantity: number, pricingLocationId?: string, cart: CartLine[] = []) {
  const otherLocations = cart.flatMap((line) => line.variantId === variantId && line.pricingLocation?.id !== pricingLocationId
    ? [{ variantId, quantity: line.quantity, pricingLocationId: line.pricingLocation?.id, inheritedLocation: line.inheritedLocation }] : []);
  let response: Response;
  try {
    response = await fetch("/api/store/quote", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ marketCode: market.toUpperCase(), items: [{ variantId, quantity, pricingLocationId }, ...otherLocations] }),
    });
  } catch { return null; } // offline: the cart and checkout check again
  const data = await response.json();
  if (!response.ok) throw new Error(data.error === "validation" ? "Check the item quantity and try again." : data.error ?? "Could not check this item.");
  const stock = (data as { stock?: { ok: boolean; available: number | null }[] }).stock?.[0];
  const price = (data as { lines?: { unitPrice: number }[] }).lines?.[0]?.unitPrice;
  return stock ? { ...stock, price } : null;
}
