"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CelebrationPhoto } from "@/lib/store";

const who = (p: CelebrationPhoto) => [p.name, [p.place, p.year].filter(Boolean).join(" · ")].filter(Boolean).join(" — ");
const STEP = 3; // strings (rows) added each time

/** Clothesline gallery: prints hang from strings with pegs and sway. More strings load as you scroll. Click a print to open it full screen (arrows, swipe, Esc). */
export function CelebrationWall({ photos: all, market }: { photos: CelebrationPhoto[]; market: string }) {
  // year tabs: the latest 3 years that have photos (newest = default); older or undated photos sit under "Earlier"
  const years = useMemo(() => [...new Set(all.map((p) => p.year).filter((y): y is number => !!y))].sort((a, b) => b - a), [all]);
  const tabs = years.slice(0, 3);
  const hasEarlier = all.some((p) => !p.year || !tabs.includes(p.year));
  const [tab, setTab] = useState<number | "earlier">(tabs[0] ?? "earlier");
  const photos = useMemo(() => (tabs.length ? all.filter((p) => (tab === "earlier" ? !p.year || !tabs.includes(p.year) : p.year === tab)) : all), [all, tab, tabs]);
  useEffect(() => { setRows(STEP); setAt(null); }, [tab]);
  const [per, setPer] = useState(3);
  const [rows, setRows] = useState(STEP);
  const [at, setAt] = useState<number | null>(null);
  const [view, setView] = useState(0); // viewer: 0 = decorated photo, 1 = the idol on its own
  const [flipped, setFlipped] = useState<Set<string>>(new Set()); // touch screens: prints turned over with the button
  useEffect(() => setView(0), [at]);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const set = () => setPer(window.innerWidth < 640 ? 1 : window.innerWidth < 1000 ? 2 : 3);
    set(); window.addEventListener("resize", set);
    return () => window.removeEventListener("resize", set);
  }, []);

  const lines = useMemo(() => { const out: CelebrationPhoto[][] = []; for (let i = 0; i < photos.length; i += per) out.push(photos.slice(i, i + per)); return out; }, [photos, per]);
  const more = lines.length > rows;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) setRows((r) => r + STEP); }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [more, rows]);

  const shown = Math.min(photos.length, rows * per);
  const step = useCallback((d: number) => setAt((i) => (i == null ? i : (i + d + photos.length) % photos.length)), [photos.length]);
  useEffect(() => {
    if (at == null) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setAt(null); else if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1); };
    document.addEventListener("keydown", key);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = prev; };
  }, [at, step]);
  const touch = useRef(0);
  const cur = at != null ? photos[at] : null;

  return (
    <>
      {tabs.length > 0 && (tabs.length > 1 || hasEarlier) && (
        <div className="cw-tabs" role="tablist" aria-label="Year">
          {tabs.map((y) => <button key={y} role="tab" aria-selected={tab === y} className={tab === y ? "on" : ""} onClick={() => setTab(y)}>{y}</button>)}
          {hasEarlier && <button role="tab" aria-selected={tab === "earlier"} className={tab === "earlier" ? "on" : ""} onClick={() => setTab("earlier")}>Earlier</button>}
        </div>
      )}
      <div className="cw-rows">
        {lines.slice(0, rows).map((line, r) => (
          <div className="cw-row" key={r}>
            {line.map((p, j) => {
              const i = r * per + j, n = i;
              return (
                <figure key={p.id} className="cw-pol" style={{ ["--r" as string]: `${((n * 37) % 9) - 4}deg`, ["--n" as string]: n % 7, ["--d" as string]: j } as React.CSSProperties}>
                  <button className="cw-main" onClick={() => setAt(i)} aria-label={`Open photo${p.name ? ` from ${p.name}` : ""}`}>
                    <span className={`cw-ph ${p.image2 ? "two" : ""} ${flipped.has(p.id) ? "flip" : ""}`}>
                      <span className="cw-in">
                        <img className="cw-face" src={p.thumb || p.image} alt={p.caption || `${p.name || "Customer"} celebrating with an UtsavVibe idol`} width={480} height={480} loading={r < 2 ? "eager" : "lazy"} />
                        {p.image2 && <img className="cw-face cw-back" src={p.thumb2 || p.image2} alt={`The idol from ${p.name || "this customer"}'s celebration`} width={480} height={480} loading="lazy" />}
                      </span>
                    </span>
                    <span className="cw-cap-in"><b>{p.name || "Happy customer"}</b><span>{[p.place, p.year].filter(Boolean).join(" · ")}</span></span>
                  </button>
                  {p.image2 && <button className="cw-flip" onClick={() => setFlipped((f) => { const n = new Set(f); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} aria-pressed={flipped.has(p.id)}>{flipped.has(p.id) ? "See the setup" : "See the idol"}</button>}
                </figure>
              );
            })}
          </div>
        ))}
      </div>
      {photos.length > per && <p className="cw-count">Showing {shown} of {photos.length}</p>}
      {more && <><button className="cw-more" onClick={() => setRows((r) => r + STEP)}>Show more</button><div ref={sentinel} style={{ height: 1 }} /></>}

      {cur && (
        <div className="cw-view" role="dialog" aria-modal="true" aria-label="Customer photo" onClick={() => setAt(null)} onTouchStart={(e) => { touch.current = e.touches[0].clientX; }} onTouchEnd={(e) => { const dx = e.changedTouches[0].clientX - touch.current; if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); }}>
          <button className="cw-x" onClick={() => setAt(null)} aria-label="Close">×</button>
          {photos.length > 1 && <><button className="cw-a l" onClick={(e) => { e.stopPropagation(); step(-1); }} aria-label="Previous">‹</button><button className="cw-a r" onClick={(e) => { e.stopPropagation(); step(1); }} aria-label="Next">›</button></>}
          <div className="cw-pane" onClick={(e) => e.stopPropagation()}>
            <img key={cur.id + view} src={view && cur.image2 ? cur.image2 : cur.image} alt={view && cur.image2 ? `The idol, ${who(cur)}` : cur.caption || who(cur)} />
            <div className="cw-cap">
              {cur.image2 && <div className="cw-seg" role="group" aria-label="Which photo"><button aria-pressed={!view} onClick={() => setView(0)}>The celebration</button><button aria-pressed={!!view} onClick={() => setView(1)}>The idol</button></div>}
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
