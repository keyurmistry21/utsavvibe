"use client";

import { FieldError, type useValidation } from "./validation";
import { useId, useMemo, useState } from "react";
import { Plus } from "../Icons";

export type Sugg = { label: string; url: string; group: string };

/** Link field with type-ahead: matches the typed text against the title and the path of collections, pages, blog posts, gallery and policies. */
function LinkInput({ id, value, placeholder, suggest, onText, onPick, props }: { id: string; value: string; placeholder: string; suggest: Sugg[]; onText: (v: string) => void; onPick: (s: Sugg) => void; props: object }) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const list = useId();
  const hits = useMemo(() => {
    const t = value.trim().toLowerCase().replace(/^\//, "");
    const all = !t || suggest.some((s) => s.url.toLowerCase() === value.trim().toLowerCase()) ? (t ? [] : suggest) : suggest.filter((s) => s.label.toLowerCase().includes(t) || s.url.toLowerCase().includes(t) || s.group.toLowerCase().startsWith(t));
    return all.slice(0, 30);
  }, [value, suggest]);
  const show = open && hits.length > 0;
  const pick = (s: Sugg) => { onPick(s); setOpen(false); };
  return (
    <div className="linkpick" style={{ position: "relative" }}>
      <input id={id} value={value} placeholder={placeholder} autoComplete="off" role="combobox" aria-expanded={show} aria-controls={list} aria-autocomplete="list"
        onChange={(e) => { onText(e.target.value); setOpen(true); setHi(0); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!show) { if (e.key === "ArrowDown") { setOpen(true); } return; }
          if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(hits.length - 1, h + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
          else if (e.key === "Enter") { e.preventDefault(); pick(hits[hi]); }
          else if (e.key === "Escape") setOpen(false);
        }}
        {...props}
        onBlur={(e) => { setTimeout(() => setOpen(false), 120); (props as { onBlur?: (e: React.FocusEvent<HTMLInputElement>) => void }).onBlur?.(e); }} />
      {show && (
        <ul id={list} role="listbox" style={{ position: "absolute", zIndex: 30, left: 0, right: 0, top: "100%", margin: "4px 0 0", padding: 4, listStyle: "none", maxHeight: 260, overflow: "auto", background: "var(--card, #fff)", border: "1px solid rgba(0,0,0,.15)", borderRadius: 10, boxShadow: "0 10px 30px rgba(0,0,0,.15)" }}>
          {hits.map((s, i) => (
            <li key={s.url} role="option" aria-selected={i === hi} onMouseDown={(e) => { e.preventDefault(); pick(s); }} onMouseEnter={() => setHi(i)}
              style={{ padding: "6px 10px", borderRadius: 6, cursor: "pointer", display: "flex", justifyContent: "space-between", gap: 12, background: i === hi ? "rgba(0,0,0,.07)" : undefined }}>
              <span><b style={{ fontWeight: 600 }}>{s.label}</b> <span className="muted">{s.url}</span></span><span className="muted" style={{ fontSize: 12 }}>{s.group}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Sub = { label: string; url: string };
type Item = { label: string; url: string; children?: Sub[] };

export const urlErr = (u: string) => (!u.trim() ? "Enter a link" : /^\/[^\s]*$/.test(u.trim()) || /^https?:\/\/[^\s]+$/.test(u.trim()) || /^mailto:[^\s@]+@[^\s@]+$/.test(u.trim()) ? "" : "Use a path like /pages/about, or a full https:// link");

export type { Item };
export function MenuCard({ title, hint, items, onChange, val, id, quick, subs, suggest = [] }: { title: string; hint: string; items: Item[]; onChange: (i: Item[]) => void; val: ReturnType<typeof useValidation>; id: string; quick: { label: string; url: string }[]; subs?: boolean; suggest?: Sugg[] }) {
  const move = (i: number, d: number) => { const n = [...items]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; onChange(n); };
  const set = (i: number, p: Partial<Item>) => onChange(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const setSub = (i: number, j: number, p: Partial<Sub>) => set(i, { children: (items[i].children ?? []).map((c, k) => (k === j ? { ...c, ...p } : c)) });
  return (
    <div className="card pf-sec pf-menu">
      <header><h3>{title}</h3><p>{hint}</p></header>
      {!items.length && <div className="pf-menu-empty">No links yet. Add one below, or use Quick add.</div>}
      <ol className="pf-items">
        {items.map((it, i) => (
          <li key={i} className="pf-item">
            <div className="pf-item-row">
              <span className="pf-pos" aria-hidden>{i + 1}</span>
              <div className="field"><label htmlFor={`${id}-l${i}`}>Label</label><input id={`${id}-l${i}`} value={it.label} onChange={(e) => set(i, { label: e.target.value })} {...val.props(`${id}-l${i}`)} /><FieldError small k={`${id}-l${i}`} msg={val.err(`${id}-l${i}`)} /></div>
              <div className="field grow"><label htmlFor={`${id}-u${i}`}>Link</label><LinkInput id={`${id}-u${i}`} value={it.url} placeholder="Type to search: /pages/about" suggest={suggest} onText={(url) => set(i, { url })} onPick={(sg) => set(i, { url: sg.url, ...(it.label.trim() ? {} : { label: sg.label }) })} props={val.props(`${id}-u${i}`)} /><FieldError small k={`${id}-u${i}`} msg={val.err(`${id}-u${i}`)} /></div>
              <div className="pf-acts">
                <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                <button type="button" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}>↓</button>
                <button type="button" className="rm" aria-label={`Remove ${it.label || "item"}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>Remove</button>
              </div>
            </div>
            {subs && (
              <div className="pf-subs">
                {(it.children ?? []).map((c, j) => (
                  <div key={j} className="pf-sub-row">
                    <div className="field"><label htmlFor={`${id}-sl${i}-${j}`}>Drop-down label</label><input id={`${id}-sl${i}-${j}`} value={c.label} onChange={(e) => setSub(i, j, { label: e.target.value })} {...val.props(`${id}-sl${i}-${j}`)} /><FieldError small k={`${id}-sl${i}-${j}`} msg={val.err(`${id}-sl${i}-${j}`)} /></div>
                    <div className="field grow"><label htmlFor={`${id}-su${i}-${j}`}>Link</label><LinkInput id={`${id}-su${i}-${j}`} value={c.url} placeholder="Type to search: /collections/all-rakhi" suggest={suggest} onText={(url) => setSub(i, j, { url })} onPick={(sg) => setSub(i, j, { url: sg.url, ...(c.label.trim() ? {} : { label: sg.label }) })} props={val.props(`${id}-su${i}-${j}`)} /><FieldError small k={`${id}-su${i}-${j}`} msg={val.err(`${id}-su${i}-${j}`)} /></div>
                    <div className="pf-acts"><button type="button" className="rm" onClick={() => set(i, { children: (it.children ?? []).filter((_, k) => k !== j) })}>Remove</button></div>
                  </div>
                ))}
                <button type="button" className="pf-add-sub" onClick={() => set(i, { children: [...(it.children ?? []), { label: "", url: "" }] })}>+ Add drop-down link</button>
              </div>
            )}
          </li>
        ))}
      </ol>
      <button className="pf-add" onClick={() => onChange([...items, { label: "", url: "" }])}><Plus />Add menu item</button>
      {!!quick.length && (
        <div className="pf-quick"><span>Quick add</span>
          {quick.map((p) => <button key={p.url} type="button" onClick={() => onChange([...items, { label: p.label, url: p.url }])}>+ {p.label}</button>)}
        </div>
      )}
    </div>
  );
}
