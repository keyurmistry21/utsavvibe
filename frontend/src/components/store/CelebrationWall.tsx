"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CelebrationPhoto } from "@/lib/store";

const who = (p: CelebrationPhoto) => [p.name, [p.place, p.year].filter(Boolean).join(" · ")].filter(Boolean).join(" — ");

/** Masonry wall of customer photos. Cards rise in as you scroll, tilt toward the pointer, and open in a full-screen viewer (arrows, swipe, Esc). */
export function CelebrationWall({ photos, market }: { photos: CelebrationPhoto[]; market: string }) {
  const [at, setAt] = useState<number | null>(null);
  const wall = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const els = wall.current?.querySelectorAll<HTMLElement>(".cw-card");
    if (!els) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [photos]);

  const step = useCallback((d: number) => setAt((i) => (i == null ? i : (i + d + photos.length) % photos.length)), [photos.length]);
  useEffect(() => {
    if (at == null) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setAt(null); else if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1); };
    document.addEventListener("keydown", key);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = prev; };
  }, [at, step]);

  const tilt = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== "mouse") return;
    const el = e.currentTarget, r = el.getBoundingClientRect();
    el.style.setProperty("--ry", `${((e.clientX - r.left) / r.width - 0.5) * 10}deg`);
    el.style.setProperty("--rx", `${(0.5 - (e.clientY - r.top) / r.height) * 10}deg`);
  };
  const flat = (e: React.PointerEvent<HTMLElement>) => { e.currentTarget.style.setProperty("--rx", "0deg"); e.currentTarget.style.setProperty("--ry", "0deg"); };
  const touch = useRef(0);
  const cur = at != null ? photos[at] : null;

  return (
    <>
      <div className="cw-wall" ref={wall}>
        {photos.map((p, i) => (
          <figure key={p.id} className="cw-card" style={{ transitionDelay: `${(i % 6) * 70}ms` }} onPointerMove={tilt} onPointerLeave={flat}>
            <button onClick={() => setAt(i)} aria-label={`Open photo${p.name ? ` from ${p.name}` : ""}`}>
              <img src={p.image} alt={p.caption || `${p.name || "Customer"} celebrating with an UtsavVibe idol`} width={p.width || 800} height={p.height || 1000} loading={i < 6 ? "eager" : "lazy"} />
              <span className="cw-shade" aria-hidden />
              <figcaption><b>{p.name}</b><span>{[p.place, p.year].filter(Boolean).join(" · ")}</span></figcaption>
            </button>
          </figure>
        ))}
      </div>

      {cur && (
        <div className="cw-view" role="dialog" aria-modal="true" aria-label="Customer photo" onClick={() => setAt(null)} onTouchStart={(e) => { touch.current = e.touches[0].clientX; }} onTouchEnd={(e) => { const dx = e.changedTouches[0].clientX - touch.current; if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); }}>
          <button className="cw-x" onClick={() => setAt(null)} aria-label="Close">×</button>
          {photos.length > 1 && <><button className="cw-a l" onClick={(e) => { e.stopPropagation(); step(-1); }} aria-label="Previous">‹</button><button className="cw-a r" onClick={(e) => { e.stopPropagation(); step(1); }} aria-label="Next">›</button></>}
          <div className="cw-pane" onClick={(e) => e.stopPropagation()}>
            <img key={cur.id} src={cur.image} alt={cur.caption || who(cur)} />
            <div className="cw-cap">
              {cur.caption && <p>“{cur.caption}”</p>}
              <b>{who(cur)}</b>
              {cur.productHandle && <Link href={`/${market}/products/${cur.productHandle}`} className="tbtn">Get this idol</Link>}
              <small>{at! + 1} / {photos.length}</small>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
