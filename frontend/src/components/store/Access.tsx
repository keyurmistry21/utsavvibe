"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Access, Feature } from "../../../../shared/customerAccess";
import type { CartLine } from "./cart";

type Lists = { cart: CartLine[]; wishlist: string[] };
type Data = Lists & { access: Access };
type Change = <K extends keyof Lists>(kind: K, update:(items:Lists[K])=>Lists[K])=>Promise<boolean>;
const Context = createContext<{
  data: Data | null; change: Change; control:(key:Feature)=>React.ButtonHTMLAttributes<HTMLButtonElement>;
  allowed:(key:Feature)=>boolean; deny:()=>void;
} | null>(null);
export const useAccess = () => useContext(Context)!;

export function AccessProvider({market,children}:{market:string;children:React.ReactNode}){
  const url = "/api/store/basket/"+market;
  const [data,setData] = useState<Data|null>(null);
  const current = useRef<Data|null>(null);
  const queue = useRef(Promise.resolve());
  const pending = useRef<Promise<void> | null>(null);
  const deny = useCallback(()=>{
    const a = current.current?.access;
    if(a?.mode==="login" && !a.member) location.assign("/"+market+"/account");
    else if(a?.mode==="denied" || a?.mode==="login") location.assign("/"+market+"/access-denied");
    else alert(a?.message || "Unable to load permissions. Please reload.");
  },[market]);
  const change:Change = useCallback(<K extends keyof Lists,>(kind:K,update:(items:Lists[K])=>Lists[K])=>{
    const task = queue.current.then(async()=>{
      await pending.current;
      const d = current.current;
      if(!d || d.access.denied.includes(kind)){deny();return false;}
      const before = d[kind], after = update(before);
      if(JSON.stringify(before)===JSON.stringify(after)) return true;
      const res = await fetch(url,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind,before,after})});
      if(res.status===403){deny();return false;}
      const result = await res.json();
      if(!res.ok) throw new Error(result.error || "Could not save changes.");
      current.current = {...d,[kind]:result};
      setData(current.current);
      return true;
    }).catch(e=>{alert(e.message);return false;});
    queue.current = task.then(()=>{});
    return task;
  },[url,deny]);
  useEffect(()=>{
    if(pending.current) return;
    pending.current = (async()=>{
      const res = await fetch(url,{cache:"no-store"});
      if(!res.ok) return;
      const d:Data = await res.json();
      current.current = d;
      setData(d);
      for(const kind of ["cart","wishlist"] as const){
        const key = kind==="cart" ? "cart:"+market : "wishlist:v1";
        if(d[kind].length || d.access.denied.includes(kind) || d.access.denied.includes(kind==="cart"?"add":"like")) continue;
        try{
          const raw = JSON.parse(localStorage.getItem(key) || "null");
          const list = Array.isArray(raw) ? raw : raw?.lines?.map((l:CartLine)=>raw.pricingLocation ? {...l,pricingLocation:raw.pricingLocation,inheritedLocation:true} : l);
          if(list?.length) void change(kind,old=>old.length ? old : list).then(ok=>{if(ok) localStorage.removeItem(key);});
        } catch {}
      }
    })().catch(()=>{alert("Could not load your cart and wishlist.");});
  },[url,market,change]);
  const allowed = (key:Feature)=>!!data && !data.access.denied.includes(key);
  const control = (key:Feature): React.ButtonHTMLAttributes<HTMLButtonElement> => {
    if(allowed(key)) return {};
    if(!data || data.access.mode==="disable") return {disabled:true,title:data?.access.message};
    if(data.access.mode==="hide") return {hidden:true,style:{display:"none"}};
    return {onClick:e=>{e.preventDefault();e.stopPropagation();deny();}};
  };
  return <Context.Provider value={{data,change,allowed,deny,control}}>{children}</Context.Provider>;
}
