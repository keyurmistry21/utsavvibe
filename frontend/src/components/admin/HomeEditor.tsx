"use client";

import { useState } from "react";
import { heroSlides, showcases as defaultShowcases } from "@/lib/brand";
import type { HomeContent, HomeShowcase, HomeSlide } from "@/lib/store";

const blankSlide = (): HomeSlide => ({ image: "", alt: "", sub: "", title1: "", title2: "", text: "", button: "Shop now", href: "/collections/all" });
const blankShow = (): HomeShowcase => ({ small: "", title1: "", title2: "", text: "", button: "Shop now", href: "/collections/all", reverse: false, tint: false, images: [{ image: "", href: "" }, { image: "", href: "" }, { image: "", href: "" }] });

/** Home page content: hero slides and the picture sections. Empty = the built-in content. Every picture and button can link to any store page. */
export function HomeEditor({ value, onChange, suggest }: { value: HomeContent; onChange: (v: HomeContent) => void; suggest: string[] }) {
  const [up, setUp] = useState("");
  const [err, setErr] = useState("");
  const upload = async (file: File, done: (url: string) => void, key: string) => {
    setErr("");
    if (file.size > 5 * 1024 * 1024) { setErr("Choose an image that is 5 MB or smaller."); return; }
    setUp(key);
    try {
      const r = await fetch("/api/admin/online-store/preferences/logos", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/octet-stream" }, body: file });
      const d = await r.json().catch(() => null);
      if (!r.ok || typeof d?.url !== "string") throw new Error(d?.error ?? "Could not upload the image");
      done(d.url);
    } catch (e) { setErr((e as Error).message); } finally { setUp(""); }
  };
  const slides = value.slides, shows = value.showcases;
  const setSlide = (i: number, patch: Partial<HomeSlide>) => onChange({ ...value, slides: slides.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const setShow = (i: number, patch: Partial<HomeShowcase>) => onChange({ ...value, showcases: shows.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = <T,>(a: T[], i: number, d: number) => { const b = [...a], j = i + d; if (j < 0 || j >= b.length) return b; [b[i], b[j]] = [b[j], b[i]]; return b; };
  const fromDefaults = () => onChange({
    ...value,
    slides: heroSlides.map((x) => ({ image: x.image, alt: x.alt, sub: x.sub, title1: x.title[0], title2: x.title[1], text: x.text, button: x.button, href: x.href })),
  });
  const showFromDefaults = () => onChange({
    ...value,
    showcases: defaultShowcases.map((x) => ({ small: x.small, title1: x.title[0], title2: x.title[1], text: x.text, button: x.button, href: x.href, reverse: x.reverse, tint: x.tint, images: x.images.map((image) => ({ image, href: "" })) })),
  });
  const pickBtn = (key: string, cur: string, set: (u: string) => void, label = "Upload image") => (
    <span className="he-pick">
      {cur && <img src={cur} alt="" />}
      <input type="file" accept="image/png,image/webp,image/jpeg,image/gif" hidden id={`he-${key}`} onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (f) void upload(f, set, key); }} />
      <button type="button" disabled={!!up} onClick={() => document.getElementById(`he-${key}`)?.click()}>{up === key ? "Uploading…" : cur ? "Replace" : label}</button>
      {cur && <button type="button" className="rm" onClick={() => set("")}>Remove</button>}
    </span>
  );
  const link = (id: string, v: string, set: (s: string) => void, label = "Link") => (
    <div className="field"><label htmlFor={id}>{label}</label><input id={id} list="he-links" value={v} placeholder="/collections/all-rakhi" onChange={(e) => set(e.target.value)} /></div>
  );

  return (
    <div className="he">
      <datalist id="he-links">{suggest.map((u) => <option key={u} value={u} />)}</datalist>
      {err && <div className="error">{err}</div>}

      <h4>Top slider</h4>
      <p className="muted">{slides.length ? `${slides.length} slide${slides.length > 1 ? "s" : ""}. Delete them all to go back to the built-in slides.` : "Showing the built-in slides."}</p>
      {!slides.length && <button type="button" onClick={fromDefaults}>Edit the current slides</button>}
      {slides.map((s, i) => (
        <div className="he-card" key={i}>
          <div className="he-head"><b>Slide {i + 1}</b><span><button type="button" disabled={i === 0} onClick={() => onChange({ ...value, slides: move(slides, i, -1) })}>↑</button><button type="button" disabled={i === slides.length - 1} onClick={() => onChange({ ...value, slides: move(slides, i, 1) })}>↓</button><button type="button" className="rm" onClick={() => onChange({ ...value, slides: slides.filter((_, j) => j !== i) })}>Delete</button></span></div>
          <div className="field"><label>Picture</label>{pickBtn(`s${i}`, s.image, (image) => setSlide(i, { image }))}</div>
          <div className="pf-grid2">
            <div className="field"><label>Small line above</label><input maxLength={120} value={s.sub} onChange={(e) => setSlide(i, { sub: e.target.value })} /></div>
            <div className="field"><label>Picture description (for screen readers)</label><input maxLength={160} value={s.alt} onChange={(e) => setSlide(i, { alt: e.target.value })} /></div>
            <div className="field"><label>Heading, coloured part</label><input maxLength={80} value={s.title1} onChange={(e) => setSlide(i, { title1: e.target.value })} /></div>
            <div className="field"><label>Heading, rest</label><input maxLength={80} value={s.title2} onChange={(e) => setSlide(i, { title2: e.target.value })} /></div>
          </div>
          <div className="field"><label>Text</label><textarea rows={3} maxLength={500} value={s.text} onChange={(e) => setSlide(i, { text: e.target.value })} /></div>
          <div className="pf-grid2">
            <div className="field"><label>Button name</label><input maxLength={40} value={s.button} onChange={(e) => setSlide(i, { button: e.target.value })} /></div>
            {link(`sl${i}`, s.href, (href) => setSlide(i, { href }), "Button link")}
          </div>
        </div>
      ))}
      {slides.length > 0 && slides.length < 10 && <button type="button" onClick={() => onChange({ ...value, slides: [...slides, blankSlide()] })}>Add slide</button>}

      <h4 style={{ marginTop: 24 }}>Picture sections</h4>
      <p className="muted">{shows.length ? "Each section has a heading, text, a button and up to 3 pictures. Every picture can link to its own product." : "Showing the built-in sections."}</p>
      {!shows.length && <button type="button" onClick={showFromDefaults}>Edit the current sections</button>}
      {shows.map((s, i) => (
        <div className="he-card" key={i}>
          <div className="he-head"><b>Section {i + 1}</b><span><button type="button" disabled={i === 0} onClick={() => onChange({ ...value, showcases: move(shows, i, -1) })}>↑</button><button type="button" disabled={i === shows.length - 1} onClick={() => onChange({ ...value, showcases: move(shows, i, 1) })}>↓</button><button type="button" className="rm" onClick={() => onChange({ ...value, showcases: shows.filter((_, j) => j !== i) })}>Delete</button></span></div>
          <div className="pf-grid2">
            <div className="field"><label>Small line</label><input maxLength={40} value={s.small} onChange={(e) => setShow(i, { small: e.target.value })} /></div>
            <div />
            <div className="field"><label>Heading, coloured part</label><input maxLength={60} value={s.title1} onChange={(e) => setShow(i, { title1: e.target.value })} /></div>
            <div className="field"><label>Heading, rest</label><input maxLength={60} value={s.title2} onChange={(e) => setShow(i, { title2: e.target.value })} /></div>
          </div>
          <div className="field"><label>Text</label><textarea rows={3} maxLength={600} value={s.text} onChange={(e) => setShow(i, { text: e.target.value })} /></div>
          <div className="pf-grid2">
            <div className="field"><label>Button name</label><input maxLength={40} value={s.button} onChange={(e) => setShow(i, { button: e.target.value })} /></div>
            {link(`sh${i}`, s.href, (href) => setShow(i, { href }), "Button link")}
          </div>
          <label className="check"><input type="checkbox" checked={s.reverse} onChange={(e) => setShow(i, { reverse: e.target.checked })} />Pictures on the right</label>
          <label className="check"><input type="checkbox" checked={s.tint} onChange={(e) => setShow(i, { tint: e.target.checked })} />Tinted background</label>
          {[0, 1, 2].map((n) => {
            const im = s.images[n] ?? { image: "", href: "" };
            const setIm = (patch: Partial<{ image: string; href: string }>) => setShow(i, { images: [0, 1, 2].map((k) => (k === n ? { ...im, ...patch } : s.images[k] ?? { image: "", href: "" })) });
            return (
              <div className="he-img" key={n}>
                <b>{n === 0 ? "Big picture" : `Small picture ${n}`}</b>
                {pickBtn(`s${i}i${n}`, im.image, (image) => setIm({ image }))}
                {link(`sh${i}i${n}`, im.href, (href) => setIm({ href }), "Opens (product or page)")}
              </div>
            );
          })}
        </div>
      ))}
      {shows.length > 0 && shows.length < 8 && <button type="button" onClick={() => onChange({ ...value, showcases: [...shows, blankShow()] })}>Add section</button>}
    </div>
  );
}
