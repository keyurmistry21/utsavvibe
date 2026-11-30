"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useCan } from "@/lib/perms";
import { useApi } from "./hooks";
import { Modal } from "./Modal";
import { Switch } from "./Switch";

type Photo = { id: string; image: string; thumb: string; width: number; height: number; caption: string; name: string; place: string; year: number | null; productHandle: string; published: boolean };
type Form = { caption: string; name: string; place: string; year: string; productHandle: string; published: boolean };
const OK = /^image\/(jpeg|png|webp|gif)$/;

/** Online Store → Celebration gallery: upload customer photos by hand, caption them, choose which are shown and in what order. */
export function CelebrationGallery() {
  const { can } = useCan();
  const edit = can("online_store.manage");
  const { data, error, reload } = useApi<Photo[]>("/gallery/photos");
  const [busy, setBusy] = useState(0);
  const [open, setOpen] = useState<Photo | null>(null);
  const [f, setF] = useState<Form>({ caption: "", name: "", place: "", year: "", productHandle: "", published: true });
  const [saving, setSaving] = useState(false);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const upload = async (files: FileList | File[]) => {
    const list = [...files];
    if (list.some((x) => !OK.test(x.type))) toast.error("Only JPEG, PNG, WebP or GIF pictures");
    for (const file of list.filter((x) => OK.test(x.type))) {
      setBusy((n) => n + 1);
      try {
        const r = await fetch("/api/admin/gallery/images", { method: "POST", credentials: "same-origin", headers: { "content-type": file.type }, body: file });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error ?? r.statusText);
        await api("/gallery/photos", { method: "POST", json: { image: d.url, width: d.width, height: d.height, published: false }, toast: false }); // starts hidden until you add details and publish
      } catch (e) { toast.error(`${file.name}: ${(e as Error).message}`); }
      setBusy((n) => n - 1);
    }
    reload();
    toast.success("Uploaded. New photos start hidden: open one, add a caption and switch it on.");
  };

  const show = (p: Photo) => { setOpen(p); setF({ caption: p.caption, name: p.name, place: p.place, year: p.year ? String(p.year) : "", productHandle: p.productHandle, published: p.published }); };
  const save = async () => {
    if (!open) return;
    setSaving(true);
    try {
      await api(`/gallery/photos/${open.id}`, { method: "PUT", json: { caption: f.caption, name: f.name, place: f.place, year: f.year ? Number(f.year) : null, productHandle: f.productHandle, published: f.published }, toast: false });
      toast.success("Saved"); setOpen(null); reload();
    } catch (e) { toast.error((e as Error).message); }
    setSaving(false);
  };
  const toggle = async (p: Photo) => { try { await api(`/gallery/photos/${p.id}`, { method: "PUT", json: { caption: p.caption, name: p.name, place: p.place, year: p.year, productHandle: p.productHandle, published: !p.published }, toast: false }); reload(); } catch (e) { toast.error((e as Error).message); } };
  const remove = async (p: Photo) => {
    if (!confirm("Delete this photo for good? It disappears from the website.")) return;
    try { await api(`/gallery/photos/${p.id}`, { method: "DELETE", toast: false }); setOpen(null); reload(); toast.success("Deleted"); } catch (e) { toast.error((e as Error).message); }
  };
  const move = async (i: number, d: number) => {
    if (!data) return;
    const ids = data.map((p) => p.id); const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try { await api("/gallery/photos/order", { method: "PUT", json: { ids }, toast: false }); reload(); } catch (e) { toast.error((e as Error).message); }
  };

  const live = data?.filter((p) => p.published).length ?? 0;
  return (
    <>
      <div className="pagehead">
        <h2>Celebration gallery</h2>
        <span className="headtools"><a className="btn-link" href="/uk/celebrations" target="_blank" rel="noreferrer">View on website ↗</a>{edit && <button className="btn-link primary" onClick={() => input.current?.click()}>Upload photos</button>}</span>
      </div>
      <p className="muted" style={{ marginTop: -4 }}>Pick the best photos of customers celebrating with their UtsavVibe idols. Only photos switched on appear on the website ({live} live now). Only upload pictures you have the customer's permission to show.</p>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden onChange={(e) => { if (e.target.files) upload(e.target.files); e.target.value = ""; }} />
      {error && <div className="error">{error}</div>}

      {edit && (
        <div className={`cg-drop ${drag ? "on" : ""}`} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files); }}>
          {busy > 0 ? <b>Uploading {busy} photo{busy > 1 ? "s" : ""}…</b> : <><b>Drop photos here</b><span>or <button className="link" onClick={() => input.current?.click()}>choose from your computer</button> · JPEG, PNG, WebP · up to 15 MB each</span></>}
        </div>
      )}

      <div className="cg-grid">
        {data?.map((p, i) => (
          <div key={p.id} className={`cg-card ${p.published ? "" : "off"}`}>
            <button className="cg-img" onClick={() => show(p)} aria-label="Edit photo"><img src={p.thumb || p.image} alt={p.caption} loading="lazy" /><span className={`cg-badge ${p.published ? "on" : ""}`}>{p.published ? "Shown" : "Hidden"}</span></button>
            <div className="cg-meta">
              <b>{p.name || "No name"}</b><small>{[p.place, p.year].filter(Boolean).join(" · ") || "No place yet"}</small>
              {edit && <div className="cg-tools">
                <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move earlier">←</button>
                <button onClick={() => move(i, 1)} disabled={i === data.length - 1} aria-label="Move later">→</button>
                <Switch checked={p.published} onChange={() => toggle(p)} label="Show on website" />
              </div>}
            </div>
          </div>
        ))}
      </div>
      {data && !data.length && <div className="iv-empty"><div aria-hidden>📸</div><b>No photos yet</b><span>Upload your first customer celebration photo above.</span></div>}

      {open && (
        <Modal title="Photo details" onClose={() => setOpen(null)} wide footer={<>{edit && <button className="danger" onClick={() => remove(open)}>Delete</button>}<span style={{ flex: 1 }} /><button onClick={() => setOpen(null)}>Cancel</button>{edit && <button className="primary" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save"}</button>}</>}>
          <div className="cg-edit">
            <img src={open.image} alt="" />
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
