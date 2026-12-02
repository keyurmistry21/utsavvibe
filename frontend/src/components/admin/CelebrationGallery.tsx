"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useCan } from "@/lib/perms";
import { useApi } from "./hooks";
import { Banner } from "./Banner";
import { Modal } from "./Modal";
import { Switch } from "./Switch";

type Photo = { id: string; image: string; thumb: string; image2: string; thumb2: string; width: number; height: number; caption: string; name: string; place: string; year: number | null; productHandle: string; published: boolean };
type Form = { image2: string; caption: string; name: string; place: string; year: string; productHandle: string; published: boolean };
// HEIC/HEIF (iPhone photos) are converted to WebP by the server; browsers often report no type for them, so the file name is checked too
const OK = { test: (f: File) => /^image\/(jpeg|png|webp|gif|heic|heif)$/.test(f.type) || /\.(heic|heif)$/i.test(f.name) };
const ctype = (f: File) => f.type || "image/heic";

/** POST one picture and report how many bytes have been sent (fetch cannot do this). After 100% the server still converts it, so callers show "Processing" until this resolves. */
function sendImage(file: File, onProgress: (pct: number) => void): Promise<{ url: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/api/admin/gallery/images");
    x.withCredentials = true;
    x.setRequestHeader("content-type", ctype(file));
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100))); };
    x.onload = () => { let d: { url?: string; width?: number; height?: number; error?: string } = {}; try { d = JSON.parse(x.responseText); } catch { /* not JSON */ } if (x.status >= 200 && x.status < 300 && d.url) resolve({ url: d.url, width: d.width ?? 0, height: d.height ?? 0 }); else reject(new Error(d.error ?? (x.status === 413 ? "File is too large (15 MB max)" : `Upload failed (${x.status})`))); };
    x.onerror = () => reject(new Error("Network error, check your connection"));
    x.ontimeout = () => reject(new Error("Timed out"));
    x.send(file);
  });
}
type Job = { id: number; name: string; pct: number; stage: "wait" | "up" | "work" | "done" | "err"; msg?: string };
const stageText = (j: Job) => (j.stage === "wait" ? "Waiting" : j.stage === "up" ? `Uploading ${j.pct}%` : j.stage === "work" ? "Processing…" : j.stage === "done" ? "Done ✓" : j.msg ?? "Failed");

/** Online Store → Celebration gallery: upload customer photos by hand, caption them, choose which are shown and in what order. */
export function CelebrationGallery() {
  const { can } = useCan();
  const edit = can("online_store.manage");
  const { data, error, reload } = useApi<Photo[]>("/gallery/photos");
  const [jobs, setJobs] = useState<Job[]>([]);
  const patch = (id: number, p: Partial<Job>) => setJobs((js) => js.map((j) => (j.id === id ? { ...j, ...p } : j)));
  const [open, setOpen] = useState<Photo | null>(null);
  const [f, setF] = useState<Form>({ image2: "", caption: "", name: "", place: "", year: "", productHandle: "", published: true });
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "shown" | "hidden" | "noidol">("all");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [upYear, setUpYear] = useState(String(new Date().getFullYear())); // year given to new uploads
  const [autoShow, setAutoShow] = useState(true); // new uploads go live straight away unless switched off
  useEffect(() => { try { if (localStorage.getItem("cg.autoShow") === "0") setAutoShow(false); } catch {} }, []);
  const setAuto = (v: boolean) => { setAutoShow(v); try { localStorage.setItem("cg.autoShow", v ? "1" : "0"); } catch {} };
  const input = useRef<HTMLInputElement>(null);

  const upload = async (files: FileList | File[]) => {
    const list = [...files];
    if (list.some((x) => !OK.test(x))) toast.error("Only JPEG, PNG, WebP, GIF or HEIC pictures");
    const good = list.filter((x) => OK.test(x));
    if (!good.length) return;
    const base = Date.now();
    setJobs((js) => [...js.filter((j) => j.stage === "err"), ...good.map((f, i): Job => ({ id: base + i, name: f.name, pct: 0, stage: "wait" }))]);
    let ok = 0;
    for (const [i, file] of good.entries()) {
      const id = base + i;
      patch(id, { stage: "up" });
      try {
        const d = await sendImage(file, (pct) => patch(id, pct >= 100 ? { pct, stage: "work" } : { pct }));
        patch(id, { stage: "work", pct: 100 });
        await api("/gallery/photos", { method: "POST", json: { image: d.url, width: d.width, height: d.height, published: autoShow, year: upYear ? Number(upYear) : null }, toast: false });
        patch(id, { stage: "done" }); ok++;
        reload();
      } catch (e) { patch(id, { stage: "err", msg: `Failed: ${(e as Error).message}` }); }
    }
    if (ok) toast.success(`${ok} photo${ok > 1 ? "s" : ""} uploaded${autoShow ? " and shown on the website" : ". They are hidden: switch them on when ready"}.`);
    setTimeout(() => setJobs((js) => js.filter((j) => j.stage !== "done")), 2500);
  };

  const [up2, setUp2] = useState(false);
  const [pct2, setPct2] = useState(0);
  const idolInput = useRef<HTMLInputElement>(null);
  const uploadIdol = async (file: File) => {
    if (!OK.test(file)) return toast.error("Only JPEG, PNG, WebP, GIF or HEIC pictures");
    setUp2(true); setPct2(0);
    try {
      const d = await sendImage(file, setPct2);
      setF((x) => ({ ...x, image2: d.url }));
    } catch (e) { toast.error((e as Error).message); }
    setUp2(false);
  };

  const show = (p: Photo) => { setOpen(p); setF({ image2: p.image2 ?? "", caption: p.caption, name: p.name, place: p.place, year: p.year ? String(p.year) : "", productHandle: p.productHandle, published: p.published }); };
  const save = async () => {
    if (!open) return;
    setSaving(true);
    try {
      await api(`/gallery/photos/${open.id}`, { method: "PUT", json: { image2: f.image2, caption: f.caption, name: f.name, place: f.place, year: f.year ? Number(f.year) : null, productHandle: f.productHandle, published: f.published }, toast: false });
      toast.success("Saved"); setOpen(null); reload();
    } catch (e) { toast.error((e as Error).message); }
    setSaving(false);
  };
  const toggle = async (p: Photo) => { try { await api(`/gallery/photos/${p.id}`, { method: "PUT", json: { caption: p.caption, name: p.name, place: p.place, year: p.year, productHandle: p.productHandle, published: !p.published }, toast: false }); reload(); } catch (e) { toast.error((e as Error).message); } };
  const remove = async (p: Photo) => {
    if (!confirm("Delete this photo for good? It disappears from the website.")) return;
    try { await api(`/gallery/photos/${p.id}`, { method: "DELETE", toast: false }); setOpen(null); reload(); toast.success("Deleted"); } catch (e) { toast.error((e as Error).message); }
  };

  const all = data ?? [];
  const live = all.filter((p) => p.published).length;
  const noIdol = all.filter((p) => !p.image2).length;
  const needle = q.trim().toLowerCase();
  const list = all.filter((p) => (filter === "all" || (filter === "shown" ? p.published : filter === "hidden" ? !p.published : !p.image2)) && (!needle || [p.name, p.place, p.caption, String(p.year ?? "")].some((t) => t.toLowerCase().includes(needle))));
  const canSort = edit && filter === "all" && !needle; // dragging only makes sense when the whole list is visible
  const full = (p: Photo, published: boolean) => ({ caption: p.caption, name: p.name, place: p.place, year: p.year, productHandle: p.productHandle, published });

  const drop = async (target: string) => {
    const from = dragId; setDragId(null); setOver(null);
    if (!from || from === target) return;
    const ids = all.map((p) => p.id).filter((id) => id !== from);
    ids.splice(ids.indexOf(target), 0, from);
    try { await api("/gallery/photos/order", { method: "PUT", json: { ids }, toast: false }); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const bulkShow = async (published: boolean) => {
    const picked = all.filter((p) => sel.has(p.id));
    try { await Promise.all(picked.map((p) => api(`/gallery/photos/${p.id}`, { method: "PUT", json: full(p, published), toast: false }))); toast.success(`${picked.length} photo${picked.length > 1 ? "s" : ""} ${published ? "shown on" : "hidden from"} the website`); setSel(new Set()); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const bulkDelete = async () => {
    const picked = all.filter((p) => sel.has(p.id));
    if (!confirm(`Delete ${picked.length} photo${picked.length > 1 ? "s" : ""} for good? This cannot be undone and the pictures are removed from the server.`)) return;
    try { await Promise.all(picked.map((p) => api(`/gallery/photos/${p.id}`, { method: "DELETE", toast: false }))); toast.success("Deleted"); setSel(new Set()); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const flip = (id: string) => setSel((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const uploading = jobs.some((j) => j.stage === "wait" || j.stage === "up" || j.stage === "work");

  return (
    <>
      <div className="pagehead">
        <h2>Celebration gallery</h2>
        <span className="headtools"><label style={{ display: "inline-flex", alignItems: "center", gap: 6, marginRight: 10 }}>Year for new uploads <input inputMode="numeric" style={{ width: 70 }} value={upYear} onChange={(e) => setUpYear(e.target.value.replace(/\D/g, "").slice(0, 4))} aria-label="Year for new uploads" /></label><a className="btn-link" href="/uk/celebrations" target="_blank" rel="noreferrer">View on website ↗</a>{edit && <label className="cg-auto" style={{ display: "inline-flex", alignItems: "center", gap: 8, marginRight: 10 }}><Switch checked={autoShow} onChange={setAuto} label="Show new uploads on the website" /><span>Show new uploads</span></label>}{edit && <button className="btn-link primary" onClick={() => input.current?.click()}>Upload photos</button>}</span>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif" multiple hidden onChange={(e) => { if (e.target.files) upload(e.target.files); e.target.value = ""; }} />
      {error && <div className="error">{error}</div>}

      <Banner
        title="Gallery summary"
        ring={{ value: data ? all.length : "–", label: "photos", segs: [{ cls: "ok", n: live }, { cls: "arch", n: all.length - live }] }}
        stats={[
          { label: "Shown on website", value: data ? live : "–", tone: "ok", on: filter === "shown", onClick: () => setFilter(filter === "shown" ? "all" : "shown") },
          { label: "Hidden", value: data ? all.length - live : "–", tone: "arch", on: filter === "hidden", onClick: () => setFilter(filter === "hidden" ? "all" : "hidden") },
          { label: "Without idol photo", value: data ? noIdol : "–", tone: "low", on: filter === "noidol", onClick: () => setFilter(filter === "noidol" ? "all" : "noidol") },
        ]}
      />
      <p className="muted cg-note">Only upload pictures you have the customer's permission to show. New uploads start hidden: open one, add a caption and switch it on.</p>

      {edit && (
        <div className={`cg-drop ${drag ? "on" : ""} ${jobs.length ? "has" : ""}`} onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrag(true); } }} onDragLeave={() => setDrag(false)} onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setDrag(false); upload(e.dataTransfer.files); }}>
          {jobs.length > 0 && <ul className="cg-jobs" aria-live="polite">{jobs.map((j) => <li key={j.id} className={j.stage}><span className="nm">{j.name}</span><span className="bar"><i style={{ width: `${j.stage === "err" ? 100 : j.pct}%` }} className={j.stage === "work" ? "busy" : ""} /></span><span className="st">{stageText(j)}</span></li>)}</ul>}
          {!uploading && <div className="cg-dz"><svg viewBox="0 0 24 24" aria-hidden><path d="M12 16V5m0 0l-4 4m4-4l4 4M5 19h14" /></svg><b>Drop photos here</b><span>or <button className="link" onClick={() => input.current?.click()}>choose from your computer</button> · JPEG, PNG, WebP or HEIC (iPhone) · up to 15 MB each</span></div>}
        </div>
      )}

      <div className="pl-tools">
        <input className="grow" type="search" placeholder="Search name, place, caption or year" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search photos" />
        <div className="inv-chips" role="group" aria-label="Show">{([["all", "All"], ["shown", "Shown"], ["hidden", "Hidden"], ["noidol", "No idol photo"]] as const).map(([k, l]) => <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{l}</button>)}</div>
        {canSort && all.length > 1 && <span className="muted cg-tip">Drag a photo to reorder</span>}
      </div>

      {sel.size > 0 && edit && (
        <div className="pl-bulk" role="toolbar" aria-label="Selected photos">
          <label><input type="checkbox" checked={list.length > 0 && list.every((p) => sel.has(p.id))} onChange={() => setSel(list.every((p) => sel.has(p.id)) ? new Set() : new Set(list.map((p) => p.id)))} aria-label="Select all" /> {sel.size} selected</label>
          <button onClick={() => bulkShow(true)}>Show on website</button>
          <button onClick={() => bulkShow(false)}>Hide</button>
          <button className="danger" onClick={bulkDelete}>Delete</button>
          <button className="link" onClick={() => setSel(new Set())}>Clear</button>
        </div>
      )}

      <div className="cg-grid">
        {!data && !error && Array.from({ length: 8 }, (_, i) => <div key={i} className="cg-card sk" aria-hidden><div className="cg-img" /><div className="cg-meta"><b /><small /></div></div>)}
        {list.map((p) => (
          <div key={p.id} className={`cg-card ${p.published ? "" : "off"} ${sel.has(p.id) ? "sel" : ""} ${dragId === p.id ? "drag" : ""} ${over === p.id && dragId !== p.id ? "over" : ""}`}
            draggable={canSort} onDragStart={(e) => { if (!canSort) return; setDragId(p.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", p.id); }}
            onDragOver={(e) => { if (dragId) { e.preventDefault(); setOver(p.id); } }} onDragEnd={() => { setDragId(null); setOver(null); }} onDrop={(e) => { if (dragId) { e.preventDefault(); drop(p.id); } }}>
            <div className="cg-img" onClick={() => show(p)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") show(p); }} aria-label={`Edit photo${p.name ? ` from ${p.name}` : ""}`}>
              <img src={p.thumb || p.image} alt={p.caption} loading="lazy" draggable={false} />
              {edit && <input type="checkbox" className="cg-chk" checked={sel.has(p.id)} onClick={(e) => e.stopPropagation()} onChange={() => flip(p.id)} aria-label="Select photo" />}
              <span className={`cg-badge ${p.published ? "on" : ""}`}>{p.published ? "Shown" : "Hidden"}</span>
              {p.image2 && <span className="cg-idol"><img src={p.thumb2 || p.image2} alt="Idol photo" draggable={false} /></span>}
              <span className="cg-hover">Edit details</span>
            </div>
            <div className="cg-meta">
              <div><b>{p.name || "No name yet"}</b><small>{[p.place, p.year].filter(Boolean).join(" · ") || "Add place and year"}</small></div>
              {edit && <Switch checked={p.published} onChange={() => toggle(p)} label="Show on website" />}
            </div>
          </div>
        ))}
      </div>
      {data && !list.length && (
        <div className="iv-empty"><div aria-hidden>📸</div>{all.length ? <><b>No photos match</b><span>Try another search or filter.</span></> : <><b>No photos yet</b><span>Upload your first customer celebration photo above.</span></>}</div>
      )}

      {open && (
        <Modal title="Photo details" onClose={() => setOpen(null)} wide footer={<>{edit && <button className="danger" onClick={() => remove(open)}>Delete</button>}<span style={{ flex: 1 }} /><button onClick={() => setOpen(null)}>Cancel</button>{edit && <button className="primary" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save"}</button>}</>}>
          <div className="cg-edit">
            <div className="cg-pair">
              <figure><img src={open.image} alt="" /><figcaption>Celebration photo (shown first)</figcaption></figure>
              <figure className="idol">
                {f.image2 ? <img src={f.image2.replace(/\.webp$/, "-thumb.webp")} alt="" /> : <div className="cg-empty">No idol photo</div>}
                <figcaption>Idol on its own (shown on hover)</figcaption>
                {edit && <div className="cg-idolbtns"><input ref={idolInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif" hidden onChange={(e) => { const x = e.target.files?.[0]; if (x) uploadIdol(x); e.target.value = ""; }} /><button type="button" onClick={() => idolInput.current?.click()} disabled={up2}>{up2 ? (pct2 >= 100 ? "Processing…" : `Uploading ${pct2}%`) : f.image2 ? "Replace" : "Add idol photo"}</button>{f.image2 && <button type="button" onClick={() => setF({ ...f, image2: "" })}>Remove</button>}{up2 && <span className="cg-up2"><i style={{ width: `${pct2}%` }} className={pct2 >= 100 ? "busy" : ""} /></span>}</div>}
              </figure>
            </div>
            <fieldset disabled={!edit} style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 12 }}>
              <div className="field"><label>Caption</label><textarea rows={3} maxLength={300} value={f.caption} onChange={(e) => setF({ ...f, caption: e.target.value })} placeholder="Our Ganesha arrived beautifully packed and the whole family loved him!" /></div>
              <div className="field"><label>Customer name (first name is enough)</label><input value={f.name} maxLength={100} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="The Patel family" /></div>
              <div className="row2"><div className="field"><label>Place</label><input value={f.place} maxLength={100} onChange={(e) => setF({ ...f, place: e.target.value })} placeholder="Toronto, ON" /></div><div className="field"><label>Year</label><input inputMode="numeric" value={f.year} onChange={(e) => setF({ ...f, year: e.target.value.replace(/\D/g, "").slice(0, 4) })} placeholder="2026" /></div></div>
              <div className="field"><label>Product link (optional: product handle)</label><input value={f.productHandle} maxLength={200} onChange={(e) => setF({ ...f, productHandle: e.target.value.trim() })} placeholder="baby-ganesha-12" /></div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 6 }}><Switch checked={f.published} onChange={(v) => setF({ ...f, published: v })} label="Show on the website" /><b>{f.published ? "Shown on the website" : "Hidden from the website"}</b></div>
            </fieldset>
          </div>
        </Modal>
      )}
    </>
  );
}
