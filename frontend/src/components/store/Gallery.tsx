"use client";

import { useRef, useState } from "react";
import { ProductArt } from "./ProductArt";
import { usePdpImage } from "./PdpImage";
import { SoldBadge } from "./SoldBadge";

/** Product gallery: the photo floats on a glowing stage, tilts in 3D toward the pointer and zooms where you point. */
export function Gallery({ images, title, soldOut = false }: { images: { url: string; thumbUrl: string; alt: string }[]; title: string; soldOut?: boolean }) {
  const [i, setI] = useState(0);
  const { url, set } = usePdpImage();
  const card = useRef<HTMLDivElement>(null);
  if (!images.length && !url) return <ProductArt title={title} size="lg" />;
  // a picked variant's own image wins until a thumbnail is clicked
  const byVariant = url ? images.findIndex((x) => x.url === url) : -1;
  const idx = byVariant >= 0 ? byVariant : Math.min(i, images.length - 1);
  const cur = url && byVariant < 0 ? { url, alt: title } : images[idx];

  const move = (e: React.PointerEvent) => {
    const el = card.current;
    if (!el || e.pointerType !== "mouse") return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty("--ry", `${(x - 0.5) * 14}deg`);
    el.style.setProperty("--rx", `${(0.5 - y) * 14}deg`);
    el.style.setProperty("--gx", `${x * 100}%`);
    el.style.setProperty("--gy", `${y * 100}%`);
    el.style.setProperty("--zx", `${x * 100}%`);
    el.style.setProperty("--zy", `${y * 100}%`);
  };
  const leave = () => {
    const el = card.current;
    if (!el) return;
    ["--rx", "--ry"].forEach((k) => el.style.setProperty(k, "0deg"));
  };
  const go = (d: number) => { const n = (idx + d + images.length) % images.length; set(images[n].url, true); setI(n); };

  return (
    <div className="pdx-gallery gallery">
      <div className="pdx-stage" onPointerMove={move} onPointerLeave={leave}>
        <span className="pdx-ring" aria-hidden />
        <span className="pdx-ring r2" aria-hidden />
        <div className="pdx-card" ref={card}>
          <img key={cur.url} className="pdx-img" src={cur.url} alt={cur.alt || title} width={1000} height={1000} fetchPriority="high" draggable={false} />
          <span className="pdx-glare" aria-hidden />
          {soldOut && <SoldBadge />}
        </div>
        {images.length > 1 && (
          <>
            <button className="pdx-nav prev" onClick={() => go(-1)} aria-label="Previous image">‹</button>
            <button className="pdx-nav next" onClick={() => go(1)} aria-label="Next image">›</button>
            <span className="pdx-count" aria-hidden>{idx + 1} / {images.length}</span>
          </>
        )}
      </div>
      {images.length > 1 && (
        <div className="pdx-thumbs thumbs">
          {images.map((img, n) => (
            <button key={img.url} className={n === idx ? "on" : ""} onClick={() => { setI(n); set(img.url, true); }} aria-label={`Show image ${n + 1}`}>
              <img src={img.thumbUrl} alt={img.alt || `${title}, image ${n + 1}`} width={72} height={72} loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
