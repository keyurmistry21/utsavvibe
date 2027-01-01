"use client";

import { createContext, useCallback, useContext } from "react";
import { useAccess } from "./Access";
import { track } from "@/lib/track";

type Ctx = { ids: string[]; has: (id: string) => boolean; toggle: (id: string) => void };
const C = createContext<Ctx | null>(null);

export function WishlistProvider({ children }: { children: React.ReactNode }) {
  const {data,change} = useAccess();
  const ids = data?.wishlist ?? [];
  const toggle = useCallback((id:string)=>{
    let adding=false;
    void change("wishlist",items=>{
      adding=!items.includes(id);
      return adding ? [id,...items] : items.filter(x=>x!==id);
    }).then(ok=>{if(ok && adding) track("wishlist_add",{pid:id});});
  },[change]);
  return <C.Provider value={{ ids, has: (id) => ids.includes(id), toggle }}>{children}</C.Provider>;
}

export const useWishlist = () => {
  const c = useContext(C);
  if (!c) throw new Error("useWishlist outside WishlistProvider");
  return c;
};

export function WishButton({ id, title, className = "" }: { id: string; title: string; className?: string }) {
  const { has, toggle } = useWishlist();
  const on = has(id);
  const {control,allowed} = useAccess();
  return (
    <button type="button" className={`wish ${on ? "on" : ""} ${className}`} aria-pressed={on} aria-label={on ? `Remove ${title} from wishlist` : `Add ${title} to wishlist`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle(id); }} {...control(!allowed("wishlist") ? "wishlist" : on ? "unlike" : "like")}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M12 20.5s-7.5-4.6-9.2-9.3C1.7 8 3.6 5 6.7 5c1.9 0 3.4 1 5.3 3 1.9-2 3.4-3 5.3-3 3.1 0 5 3 3.9 6.2-1.7 4.7-9.2 9.3-9.2 9.3z" /></svg>
    </button>
  );
}

export function WishLink({ market }: { market: string }) {
  const { ids } = useWishlist();
  const {allowed,data} = useAccess();
  if(!allowed("wishlist") && data?.access.mode==="hide") return null;
  return (
    <a href={`/${market}/wishlist`} className="sf-wish" aria-label={`Wishlist, ${ids.length} saved`}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M12 20.5s-7.5-4.6-9.2-9.3C1.7 8 3.6 5 6.7 5c1.9 0 3.4 1 5.3 3 1.9-2 3.4-3 5.3-3 3.1 0 5 3 3.9 6.2-1.7 4.7-9.2 9.3-9.2 9.3z" /></svg>
      {ids.length > 0 && <b>{ids.length}</b>}
    </a>
  );
}
