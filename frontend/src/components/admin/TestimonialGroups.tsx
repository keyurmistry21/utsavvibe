"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { useCan } from "@/lib/perms";
import type { HomeTestimonials } from "@/lib/store";
import { ArrowLeft } from "../Icons";
import { useApi } from "./hooks";
import { CopyBox } from "./CopyBox";
import { Modal } from "./Modal";
import { plainTextToEditorHtml, RichTextEditor } from "./RichTextEditor";
import { useDirty, useUnsavedGuard } from "./unsaved";

type Group = HomeTestimonials & { id: string; name: string };
type Slide = HomeTestimonials["items"][number];
type Summary = { id: string; name: string; count: number };
type Groups = { groups: Summary[]; activeId: string | null };

const path = "/online-store/sections/customer-testimonial";
const slideLimit = 20;
const blankSlide: Slide = { author: "", quote: "" };
const shortcode = (id: string) => "[testimonial:" + id + "]";
const blankGroup: Group = {
  id: "", name: "", heading: "What Our Customers", accent: "Say",
  description: "", slidesPerView: 3, showArrows: true, showDots: true, items: [blankSlide],
};

function GroupEditor({ group, canManage, onClose, onSaved }: {
  group: Group;
  canManage: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(group);
  const [slides, setSlides] = useState(() => group.items.map((slide, key) => ({ ...slide, key })));
  const nextKey = useRef(slides.length);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { dirty } = useDirty({ form, slides });

  function change(patch: Partial<Group>) {
    setForm((current) => ({ ...current, ...patch }));
  }

  function editSlide(key: number, patch: Partial<Slide>) {
    setSlides((current) => current.map((slide) => slide.key === key ? { ...slide, ...patch } : slide));
  }

  function moveSlide(index: number, offset: number) {
    setSlides((current) => {
      const target = index + offset;
      if (target < 0 || target >= current.length) return current;
      const reordered = [...current];
      [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
      return reordered;
    });
  }

  function addSlide(index = slides.length, slide: Slide = blankSlide) {
    const entry = { ...slide, key: nextKey.current++ };
    setSlides((current) => [...current.slice(0, index), entry, ...current.slice(index)]);
  }

  async function save() {
    if (pending.current || !canManage) return false;
    const { id, name, heading, accent, description, slidesPerView, showArrows, showDots } = form;
    const items = slides.map(({ author, quote, format }) => ({ author: author.trim(), quote: quote.trim(), format }));
    if (!name.trim() || !heading.trim() || items.some(({ author, quote, format }) =>
      !author || !(format === "html" ? quote.replace(/<[^>]*>|&nbsp;|&#160;/gi, " ").trim() : quote)
    )) {
      setError("Enter a group name and heading, then complete every customer name and testimonial.");
      return false;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await api(id ? path + "/" + id : path, {
        method: id ? "PUT" : "POST",
        json: { name, heading, accent, description, slidesPerView, showArrows, showDots, items },
        toast: "Testimonial group saved",
      });
      allow();
      onSaved();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const { guard, allow } = useUnsavedGuard(dirty && canManage, save);
  const readonly = !canManage || busy;
  function cancel() {
    if (dirty && !confirm("Discard your changes?")) return;
    allow();
    onClose();
  }

  return (
    <>
      {guard}
      <div className="crumbbar fq-back"><button type="button" className="link crumb" onClick={cancel} disabled={busy}><ArrowLeft />Testimonial groups</button></div>
      <div className="pagehead"><h2>{group.name || "New testimonial group"}</h2></div>
      {error && <div className="error" role="alert">{error}</div>}
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="card">
          <div className="field">
            <label htmlFor="testimonials-name">Group name</label>
            <input id="testimonials-name" value={form.name} maxLength={120} required readOnly={readonly} onChange={(e) => change({ name: e.target.value })} />
          </div>
          <div className="row">
            <div className="field">
              <label htmlFor="testimonials-heading">Heading</label>
              <input id="testimonials-heading" value={form.heading} maxLength={120} required readOnly={readonly} onChange={(e) => change({ heading: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="testimonials-accent">Highlighted heading text</label>
              <input id="testimonials-accent" value={form.accent} maxLength={80} readOnly={readonly} onChange={(e) => change({ accent: e.target.value })} />
            </div>
          </div>
          {group.id && (
            <div className="field">
              <label>Group shortcode</label>
              <CopyBox value={shortcode(group.id)} label="Testimonial shortcode" />
            </div>
          )}
          <div className="field">
            <label htmlFor="testimonials-description">Description</label>
            <textarea id="testimonials-description" value={form.description} rows={2} maxLength={200} readOnly={readonly} onChange={(e) => change({ description: e.target.value })} />
          </div>
          <div className="row">
            <div className="field">
              <label htmlFor="testimonials-per-view">Slides visible on desktop</label>
              <select id="testimonials-per-view" value={form.slidesPerView} disabled={readonly} onChange={(e) => change({ slidesPerView: Number(e.target.value) })}>
                <option value={1}>1 slide</option><option value={2}>2 slides</option><option value={3}>3 slides</option>
              </select>
            </div>
            <label className="check"><input type="checkbox" checked={form.showArrows} disabled={readonly} onChange={(e) => change({ showArrows: e.target.checked })} /> Show navigation arrows</label>
            <label className="check"><input type="checkbox" checked={form.showDots} disabled={readonly} onChange={(e) => change({ showDots: e.target.checked })} /> Show pagination dots</label>
          </div>
        </div>

        <h3>Testimonial slides</h3>
        <ol className="fq-list">
          {slides.map(({ key, author, quote, format }, index) => (
            <li key={key} className="fq-item">
              <div className="fq-head">
                <div className="fq-title"><b className="fq-no">{index + 1}</b><span>{author.trim() || "New testimonial"}</span></div>
                {canManage && (
                  <div className="fq-tools">
                    <button type="button" aria-label={`Move slide ${index + 1} up`} title="Move up" disabled={busy || index === 0} onClick={() => moveSlide(index, -1)}>&#8593;</button>
                    <button type="button" aria-label={`Move slide ${index + 1} down`} title="Move down" disabled={busy || index === slides.length - 1} onClick={() => moveSlide(index, 1)}>&#8595;</button>
                    <button type="button" aria-label={`Duplicate slide ${index + 1}`} title="Duplicate" disabled={busy || slides.length >= slideLimit} onClick={() => addSlide(index + 1, { author, quote, format })}>&#10697;</button>
                    <button type="button" className="rm" aria-label={`Remove slide ${index + 1}`} title="Remove" disabled={busy || slides.length === 1} onClick={() => setSlides((current) => current.filter((slide) => slide.key !== key))}>&#10005;</button>
                  </div>
                )}
              </div>
              <div className="fq-body">
                <div className="field">
                  <label htmlFor={`testimonials-author-${key}`}>Customer name</label>
                  <input id={`testimonials-author-${key}`} value={author} maxLength={100} required readOnly={readonly} onChange={(e) => editSlide(key, { author: e.target.value })} />
                </div>
                <div className="field">
                  <label>Testimonial text</label>
                  <RichTextEditor
                    label={`Testimonial text ${index + 1}`}
                    placeholder="Write the testimonial"
                    value={format === "html" ? quote : plainTextToEditorHtml(quote)}
                    onChange={(html) => editSlide(key, { quote: html, format: "html" })}
                    resetKey={String(key)}
                    readOnly={readonly}
                  />
                </div>
              </div>
            </li>
          ))}
        </ol>
        {canManage && (
          <>
            <button className="fq-add" type="button" disabled={busy || slides.length >= slideLimit} onClick={() => addSlide()}><b>+</b> Add testimonial</button>
            <div className="savebar">
              <span className="muted" style={{ flex: 1 }}>{slides.length} of {slideLimit} slides</span>
              <button type="button" disabled={busy} onClick={cancel}>Cancel</button>
              <button className="primary" type="submit" disabled={busy}>{busy ? "Saving..." : "Save group"}</button>
            </div>
          </>
        )}
      </form>
    </>
  );
}

export function TestimonialGroups() {
  const { can } = useCan();
  const canManage = can("online_store.manage");
  const { data, error, reload } = useApi<Groups>(path);
  const [group, setGroup] = useState<Group | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const pending = useRef(false);

  async function run(action: () => Promise<unknown>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setActionError("");
    try {
      await action();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function edit(id: string) {
    return run(async () => setGroup(await api<Group>(path + "/" + id)));
  }

  function select(id: string | null) {
    return run(async () => {
      await api(path + "/homepage", { method: "PUT", json: { id }, toast: id ? "Homepage group updated" : "Homepage testimonials hidden" });
      reload();
    });
  }

  if (group) {
    return <GroupEditor group={group} canManage={canManage} onClose={() => setGroup(null)} onSaved={() => { setGroup(null); reload(); }} />;
  }

  return (
    <>
      <div inert={!!deleteTarget}>
        <div className="pagehead">
          <h2>Testimonial groups</h2>
          {canManage && (
            <div className="headtools">
              {data?.activeId && <button type="button" disabled={busy} onClick={() => void select(null)}>Hide homepage section</button>}
              <button type="button" className="primary" disabled={busy} onClick={() => setGroup(blankGroup)}>Add testimonial group</button>
            </div>
          )}
        </div>
        <p className="muted">Choose one group for the homepage, or paste a group shortcode on its own line in other storefront content.</p>
        {(error || (!deleteTarget && actionError)) && <div className="error" role="alert">{error || actionError}</div>}
        {!data && !error && <p className="muted" role="status">Loading testimonial groups...</p>}
        {data?.groups.length === 0 && <p className="muted">No testimonial groups yet.</p>}
        <div className="fq-cards">
          {data?.groups.map((row) => {
            const active = data.activeId === row.id;
            return (
              <div className="fq-card" key={row.id}>
                <button type="button" className="fq-card-main" disabled={busy} onClick={() => void edit(row.id)}>
                  <span className="fq-ico" aria-hidden="true">&#8220;</span>
                  <b>{row.name}</b>
                  <span className="muted">{row.count} {row.count === 1 ? "slide" : "slides"}{active ? " - Shown on the homepage" : ""}</span>
                </button>
                <CopyBox value={shortcode(row.id)} label={row.name + " shortcode"} />
                <div className="fq-card-act">
                  {canManage && !active && <button type="button" disabled={busy} onClick={() => void select(row.id)}>Show on homepage</button>}
                  <button type="button" disabled={busy} onClick={() => void edit(row.id)}>{canManage ? "Edit" : "View"}</button>
                  {canManage && (
                    <>
                      <button type="button" disabled={busy} onClick={() => void run(async () => {
                        await api(path + "/" + row.id + "/duplicate", { method: "POST", toast: "Testimonial group duplicated" });
                        reload();
                      })}>Duplicate</button>
                      <button type="button" className="danger" disabled={busy} onClick={() => { setActionError(""); setDeleteTarget(row); }}>Delete</button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {deleteTarget && (
        <Modal title="Delete testimonial group?" closeDisabled={busy} dismissOnScrim={false} onClose={() => setDeleteTarget(null)} footer={
          <>
            <button type="button" autoFocus disabled={busy} onClick={() => setDeleteTarget(null)}>Cancel</button>
            <button type="button" className="danger" disabled={busy} onClick={() => void run(async () => {
              await api(path + "/" + deleteTarget.id, { method: "DELETE", toast: "Testimonial group deleted" });
              setDeleteTarget(null);
              reload();
            })}>{busy ? "Deleting..." : "Delete group"}</button>
          </>
        }>
          <p>Delete <strong>{deleteTarget.name}</strong>? Its shortcode will stop displaying the carousel.{deleteTarget.id === data?.activeId && " This also hides the homepage testimonial section."}</p>
          {actionError && <div className="error" role="alert">{actionError}</div>}
        </Modal>
      )}
    </>
  );
}
