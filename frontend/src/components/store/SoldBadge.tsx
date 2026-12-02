"use client";

import { createContext, useContext } from "react";
import type { SoldBadgeCfg } from "@/lib/store";

export const DEFAULT_SOLD: SoldBadgeCfg = { style: "tag", label: "Sold out", imageUrl: "", position: "tl", size: "medium", color: "", photo: "none" };
const Ctx = createContext<SoldBadgeCfg>(DEFAULT_SOLD);
export function SoldBadgeProvider({ badge, children }: { badge?: SoldBadgeCfg; children: React.ReactNode }) {
  return <Ctx.Provider value={{ ...DEFAULT_SOLD, ...(badge ?? {}) }}>{children}</Ctx.Provider>;
}

/** The mark laid over a sold-out product photo (the parent must be position: relative). Styles live in styles.css (.sbx-*). */
export function SoldBadgeView({ cfg }: { cfg: SoldBadgeCfg }) {
  const custom = cfg.style === "custom" && cfg.imageUrl;
  const style = custom ? "custom" : cfg.style === "custom" ? "tag" : cfg.style;
  const label = cfg.label || "Sold out";
  return (
    <div className={`sbx sbx-${style} sbx-pos-${cfg.position} sbx-sz-${cfg.size} ${cfg.color ? "sbx-colored" : ""} ${cfg.photo && cfg.photo !== "none" ? `sbx-photo-${cfg.photo}` : ""}`} style={cfg.color ? ({ "--sb": cfg.color } as React.CSSProperties) : undefined} role="img" aria-label={label}>
      {custom ? <img className="sbx-pin sbx-img" src={cfg.imageUrl} alt="" draggable={false} /> : <span className="sbx-pin sbx-t" data-label={label}>{label}</span>}
    </div>
  );
}
export function SoldBadge() {
  return <SoldBadgeView cfg={useContext(Ctx)} />;
}
