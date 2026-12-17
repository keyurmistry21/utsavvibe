"use client";

import { CartReminder } from "./CartReminder";
import { createContext, useCallback, useContext, useEffect, useState } from "react";

export type CartLocation = { id: string; name: string };
export type CartLine = {
  variantId: string;
  title: string;
  quantity: number;
  image?: string;
  pricingLocation?: CartLocation;
  inheritedLocation?: boolean;
};
type LegacyCart = { lines: CartLine[]; pricingLocation?: CartLocation | null };

export function cartLineKey(line: Pick<CartLine, "variantId" | "pricingLocation">) {
  return JSON.stringify([line.variantId, line.pricingLocation?.id ?? null]);
}

type CartCtx = {
  lines: CartLine[];
  count: number;
  add: (l: Omit<CartLine, "quantity">, qty?: number) => void;
  clearPricingLocation: (key: string) => void;
  setQty: (key: string, qty: number) => void;
  clear: () => void;
  replace: (l: CartLine[]) => void; // used by cart-reminder links
};

function addLine(lines: CartLine[], line: CartLine) {
  const key = cartLineKey(line);
  const hit = lines.find((entry) => cartLineKey(entry) === key);
  return hit
    ? lines.map((entry) => entry === hit ? { ...line, quantity: Math.min(99, entry.quantity + line.quantity) } : entry)
    : [...lines, line];
}

const Ctx = createContext<CartCtx | null>(null);
// Cart is per market: variants and prices differ between markets, so don't mix them.
const key = (market: string) => `cart:${market}`;

export function CartProvider({ market, children }: { market: string; children: React.ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [added, setAdded] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const saved: LegacyCart | CartLine[] | null = JSON.parse(localStorage.getItem(key(market)) ?? "[]");
      if (Array.isArray(saved)) {
        setLines(saved);
      } else if (Array.isArray(saved?.lines)) {
        const location = saved.pricingLocation;
        setLines(location ? saved.lines.map((line) => ({
          ...line, pricingLocation: location, inheritedLocation: true,
        })) : saved.lines);
      }
    } catch { setLines([]); }
    setReady(true);
  }, [market]);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(key(market), JSON.stringify(lines));
    } catch {}
  }, [lines, ready, market]);

  const add = useCallback<CartCtx["add"]>((line, qty = 1) => {
    setAdded(n => n + 1);
    setLines((current) => addLine(current, { ...line, quantity: qty }));
  }, []);
  const setQty = useCallback((lineKey: string, qty: number) => {
    setLines((current) => qty <= 0
      ? current.filter((entry) => cartLineKey(entry) !== lineKey)
      : current.map((entry) => cartLineKey(entry) === lineKey ? { ...entry, quantity: Math.min(99, qty) } : entry));
  }, []);
  const clear = useCallback(() => setLines([]), []);
  const replace = useCallback((items: CartLine[]) => {
    setLines(items.reduce<CartLine[]>((current, line) => addLine(current, { ...line, quantity: Math.max(1, Math.min(99, line.quantity)) }), []));
  }, []);
  const clearPricingLocation = useCallback((lineKey: string) => {
    setLines((current) => {
      const line = current.find((entry) => cartLineKey(entry) === lineKey);
      if (!line) return current;
      return addLine(current.filter((entry) => entry !== line), { ...line, pricingLocation: undefined, inheritedLocation: undefined });
    });
  }, []);

  return <Ctx.Provider value={{ lines, count: lines.reduce((s, line) => s + line.quantity, 0), add, setQty, clear, replace, clearPricingLocation }}>{children}{ready && <CartReminder market={market} lines={lines} added={added} />}</Ctx.Provider>;
}

export const useCart = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCart outside CartProvider");
  return c;
};
