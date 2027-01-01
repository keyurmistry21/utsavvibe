"use client";

import { useAccess } from "./Access";
import { CartReminder } from "./CartReminder";
import { createContext, useCallback, useContext, useState } from "react";

export type CartLocation = { id: string; name: string };
export type CartLine = {
  variantId: string;
  title: string;
  quantity: number;
  image?: string;
  pricingLocation?: CartLocation;
  inheritedLocation?: boolean;
};

export function cartLineKey(line: Pick<CartLine, "variantId" | "pricingLocation">) {
  return JSON.stringify([line.variantId, line.pricingLocation?.id ?? null]);
}

type CartCtx = {
  lines: CartLine[];
  count: number;
  add: (l: Omit<CartLine, "quantity">, qty?: number) => Promise<boolean>;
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
export function CartProvider({ market, children }: { market: string; children: React.ReactNode }) {
  const {data,change} = useAccess();
  const lines = data?.cart ?? [];
  const [added,setAdded] = useState(0);
  const add = useCallback<CartCtx["add"]>(async (line,quantity=1)=>{
    const ok = await change("cart",items=>addLine(items,{...line,quantity}));
    if(ok) setAdded(n=>n+1);
    return ok;
  },[change]);
  const setQty = useCallback((key:string,qty:number)=>{
    void change("cart",items=>items.flatMap(l=>cartLineKey(l)!==key ? [l] : qty<=0 ? [] : [{...l,quantity:Math.min(99,qty)}]));
  },[change]);
  const clear = useCallback(()=>{void change("cart",()=>[]);},[change]);
  const replace = useCallback((items:CartLine[])=>{void change("cart",()=>items.reduce<CartLine[]>(addLine,[]));},[change]);
  const clearPricingLocation = useCallback((key:string)=>{
    void change("cart",items=>{
      const line=items.find(l=>cartLineKey(l)===key);
      return line ? addLine(items.filter(l=>l!==line),{...line,pricingLocation:undefined,inheritedLocation:undefined}) : items;
    });
  },[change]);
  const ready = !!data && !data.access.denied.includes("cart");
  return <Ctx.Provider value={{ lines, count: lines.reduce((s, line) => s + line.quantity, 0), add, setQty, clear, replace, clearPricingLocation }}>{children}{ready && <CartReminder market={market} lines={lines} added={added} />}</Ctx.Provider>;
}

export const useCart = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCart outside CartProvider");
  return c;
};
