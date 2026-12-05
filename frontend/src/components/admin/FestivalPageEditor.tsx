"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { useCan } from "@/lib/perms";
import { festivalHeading, festivalPageNames, type FestivalPageHandle, type FestivalCard, type FestivalImage, type FestivalSection, type FestivalSettings } from "@/lib/festivalPages";
import { useApi } from "./hooks";
import { Modal } from "./Modal";
import { RichTextEditor } from "./RichTextEditor";
import { Switch } from "./Switch";
import { useDirty, useUnsavedGuard } from "./unsaved";

const preferences = "/admin/online-store/preferences";
const sectionTypes = {
  hero: "Hero banner",
  collections: "Featured Collection",
  features: "Why Choose Utsav Vibes",
  assurances: "Shopping assurances",
  cards: "Image and text columns",
  guide: "Visarjan Guide",
  imageText: "Image and text",
  text: "Rich text",
} satisfies Record<FestivalSection["kind"], string>;

function sectionLabel(section: FestivalSection) {
  const parts = section.kind === "assurances" ? [section.title] : [section.smallTitle, festivalHeading(section)];
  return parts.map((part) => part.trim()).filter(Boolean).join(" ") || sectionTypes[section.kind];
}

const newId = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + "-" + Date.now().toString(36);
const blankImage: FestivalImage = { src: "", alt: "" };
const blankBadge = () => ({ id: newId(), image: blankImage });
const blankCard = (): FestivalCard => ({ ...blankBadge(), title: "", href: "", html: "" });

function createSection(kind: FestivalSection["kind"], handle: FestivalPageHandle): FestivalSection {
  const base = { id: newId(), title: sectionTypes[kind], visible: true };
  const heading = { smallTitle: "", accent: "", ...(handle === "about" ? { beforeAccent: "" } : {}) };
  switch (kind) {
    case "hero": return { ...base, ...heading, kind, html: "", image: blankImage, mobileImage: blankImage, button: "", href: "" };
    case "text": return { ...base, ...heading, kind, html: "" };
    case "imageText": return { ...base, ...heading, kind, html: "", image: blankImage, eyebrow: "", button: "", href: "", imageFirst: true, band: false };
    case "guide": return { ...base, ...heading, kind, html: "", columns: 2, items: [blankBadge()] };
    case "assurances": return { ...base, kind, columns: 4, items: [blankBadge()] };
    default: return { ...base, ...heading, kind, html: "", columns: 2, items: [blankCard(), blankCard()] };
  }
}

function Field({ label, value, onChange, max, placeholder }: {
  label: string; value: string; onChange: (value: string) => void; max: number; placeholder?: string;
}) {
  return (
    <label className="field"><span>{label}</span>
      <input value={value} maxLength={max} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

type Upload = (file: File, done: (src: string) => void) => Promise<void>;

function ImageField({ label, image, onChange, upload }: {
  label: string; image: FestivalImage; onChange: (value: FestivalImage) => void; upload: Upload;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="field">
      <label>{label}</label>
      <div className="he-pick">
        {image.src && <img src={image.src} alt="" />}
        <input aria-label={label} ref={input} type="file" accept="image/png,image/webp,image/jpeg,image/gif" hidden onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void upload(file, (src) => onChange({ src, alt: image.alt }));
        }} />
        <button type="button" onClick={() => input.current?.click()}>{image.src ? "Replace image" : "Upload image"}</button>
        {image.src && <button type="button" onClick={() => onChange(blankImage)}>Remove image</button>}
      </div>
      {image.src && <Field label={label + " alt text"} max={200} value={image.alt} onChange={(alt) => onChange({ ...image, alt })} />}
    </div>
  );
}

function SectionFields({ section, handle, update, upload, removeItem, readOnly, reset }: {
  handle: FestivalPageHandle;
  section: FestivalSection;
  update: (value: FestivalSection) => void;
  upload: Upload;
  removeItem: (itemId: string, label: string) => void;
  readOnly: boolean;
  reset: string;
}) {
  const rich = (label: string, field: string, value: string, onChange: (html: string) => void) => (
    <div className="field">
      <label>{label}</label>
      <RichTextEditor value={value} resetKey={reset + ":" + field} onChange={onChange} label={label} readOnly={readOnly} />
    </div>
  );
  const link = (label: string, value: string, onChange: (href: string) => void) => (
    <Field label={label} value={value} onChange={onChange} max={500} placeholder="/collections/all-rakhi" />
  );
  const columns = "columns" in section && (
    <label className="field"><span>Desktop columns</span>
      <select value={section.columns} onChange={(event) => update({ ...section, columns: Number(event.target.value) })}>
        {[1, 2, 3, 4].map((number) => <option key={number} value={number}>{number}</option>)}
      </select>
    </label>
  );
  const body = "html" in section && rich("Section text below the heading", "html", section.html, (html) => update({ ...section, html }));

  const headingTag = section.kind === "hero" ? "H1" : "H2";
  const headingFields = section.kind !== "assurances" && <>
    <Field label={headingTag === "H1" ? "Small title above the H1" : "Small title below the H2"} value={section.smallTitle} max={200} onChange={(smallTitle) => update({ ...section, smallTitle })} />
    {handle === "about" && <Field label="Title text before the orange accent" value={section.beforeAccent ?? ""} max={200} onChange={(beforeAccent) => update({ ...section, beforeAccent })} />}
    <div className="pf-grid2">
      <Field label={`Main ${headingTag} title (${handle === "about" ? "orange accent" : "orange opening"})`} value={section.accent} max={section.kind === "hero" ? 200 : 401} onChange={(accent) => update({ ...section, accent })} />
      <Field label={`Main ${headingTag} title (black remainder)`} value={section.title} max={200} onChange={(title) => update({ ...section, title })} />
    </div>
  </>;

  if (section.kind === "hero") {
    return <>
      {headingFields}
      {body}
      <div className="pf-grid2">
        <ImageField label="Desktop image" image={section.image} upload={upload} onChange={(image) => update({ ...section, image })} />
        <ImageField label="Mobile image" image={section.mobileImage} upload={upload} onChange={(mobileImage) => update({ ...section, mobileImage })} />
        <Field label="Button label" value={section.button} max={80} onChange={(button) => update({ ...section, button })} />
        {link("Button link", section.href, (href) => update({ ...section, href }))}
      </div>
    </>;
  }
  if (section.kind === "imageText") return <>
    <Field label="Label above the heading" value={section.eyebrow} max={200} onChange={(eyebrow) => update({ ...section, eyebrow })} />
    {headingFields}
    {body}
    <ImageField label="Section image" image={section.image} upload={upload} onChange={(image) => update({ ...section, image })} />
    <div className="pf-grid2">
      <Field label="Button label" value={section.button} max={80} onChange={(button) => update({ ...section, button })} />
      {link("Button link", section.href, (href) => update({ ...section, href }))}
      <label className="check"><input type="checkbox" checked={section.imageFirst} onChange={(event) => update({ ...section, imageFirst: event.target.checked })} /> Image on the left</label>
      <label className="check"><input type="checkbox" checked={section.band} onChange={(event) => update({ ...section, band: event.target.checked })} /> Highlighted background</label>
    </div>
  </>;
  if (section.kind === "text") return <>{headingFields}{body}</>;

  if (section.kind === "assurances" || section.kind === "guide") {
    const isGuide = section.kind === "guide";
    const itemName = isGuide ? "photo" : "badge";
    const moveItem = (index: number, offset: -1 | 1) => {
      const next = index + offset;
      if (next < 0 || next >= section.items.length) return;
      const items = [...section.items];
      [items[index], items[next]] = [items[next], items[index]];
      update({ ...section, items });
    };
    return <>
      {headingFields}
      {body}
      {columns}
      {section.items.map(({ id, image }, index) => (
        <div className="he-card" key={id}>
          <ImageField label={`${isGuide ? "Guide photo" : "Badge image"} ${index + 1}`} image={image} upload={upload} onChange={(changed) => {
            update({ ...section, items: section.items.map((item) => item.id === id ? { ...item, image: changed } : item) });
          }} />
          <div className="he-head">
            {isGuide && <span>
              <button type="button" disabled={index === 0} onClick={() => moveItem(index, -1)}>Move photo up</button>
              <button type="button" disabled={index === section.items.length - 1} onClick={() => moveItem(index, 1)}>Move photo down</button>
            </span>}
            <button type="button" onClick={() => removeItem(id, image.alt || `${itemName} ${index + 1}`)}>Remove {itemName}</button>
          </div>
        </div>
      ))}
      <button type="button" onClick={() => update({ ...section, items: [...section.items, blankBadge()] })} disabled={section.items.length >= (isGuide ? 12 : 24)}>Add {itemName}</button>
    </>;
  }

  return <>
    {headingFields}
    {body}
    {columns}
    {section.items.map((item, index) => {
      const edit = (patch: Partial<FestivalCard>) => update({ ...section, items: section.items.map((other) => other.id === item.id ? { ...other, ...patch } : other) });
      return (
        <div className="he-card" key={item.id}>
          <div className="he-head"><b>{item.title || `Card ${index + 1}`}</b>
            <button type="button" onClick={() => removeItem(item.id, item.title || `card ${index + 1}`)}>Remove card</button>
          </div>
          <div className="pf-grid2">
            <Field label="Card title" value={item.title} max={200} onChange={(title) => edit({ title })} />
            {link("Card link", item.href, (href) => edit({ href }))}
          </div>
          <ImageField label="Card image" image={item.image} upload={upload} onChange={(image) => edit({ image })} />
          {rich("Card text", item.id, item.html, (html) => edit({ html }))}
        </div>
      );
    })}
    <button type="button" onClick={() => update({ ...section, items: [...section.items, blankCard()] })} disabled={section.items.length >= 24}>Add card</button>
  </>;
}

function Editor({ initial, canManage, handle, path }: {
  initial: FestivalSettings; canManage: boolean; handle: FestivalPageHandle; path: string;
}) {
  const pageName = festivalPageNames[handle];
  const pageOnly = { guide: "eco-friendly-ganesha", collections: "rakhi", imageText: "about" } as const;
  const available = (Object.keys(sectionTypes) as FestivalSection["kind"][]).filter((kind) => {
    if (kind === "assurances") return handle !== "about";
    if (kind === "guide" || kind === "collections" || kind === "imageText") return pageOnly[kind] === handle;
    return true;
  });
  const [draft, setDraft] = useState(initial);
  const [active, setActive] = useState(initial.sections[0]?.id);
  const [kind, setKind] = useState<FestivalSection["kind"]>("cards");
  const [working, setWorking] = useState<"save" | "upload" | null>(null);
  const pending = useRef(false);
  const editor = useRef<HTMLElement>(null);
  const [error, setError] = useState("");
  const [target, setTarget] = useState<{ section: string; item?: string; label: string }>();
  const { dirty, markSaved, saved } = useDirty(draft);
  const section = draft.sections.find(({ id }) => id === active);
  const index = draft.sections.findIndex(({ id }) => id === active);
  const reset = draft.revision ?? "initial";

  function update(value: FestivalSection) {
    setDraft((current) => ({ ...current, sections: current.sections.map((entry) => entry.id === value.id ? value : entry) }));
  }

  async function save() {
    if (pending.current || !canManage) return false;
    if (!dirty) return true;
    pending.current = true;
    setWorking("save");
    setError("");
    try {
      const result = await api<FestivalSettings>(path, { method: "PUT", json: draft, toast: pageName + " saved" });
      setDraft(result);
      markSaved(result);
      return true;
    } catch (error) {
      setError((error as Error).message);
      return false;
    } finally {
      setWorking(null);
      pending.current = false;
    }
  }
  const { guard } = useUnsavedGuard(dirty && canManage, save);

  const upload: Upload = async (file, done) => {
    if (pending.current || !canManage) return;
    setError("");
    if (file.size > 5 * 1024 * 1024) {
      setError("Choose an image that is 5 MB or smaller.");
      return;
    }
    pending.current = true;
    setWorking("upload");
    try {
      const response = await fetch("/api/admin/online-store/preferences/logos", {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/octet-stream" }, body: file,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.url !== "string") throw new Error(result?.error ?? "Could not upload the image");
      done(result.url);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setWorking(null);
      pending.current = false;
    }
  };

  function remove() {
    if (!target || !canManage) return;
    const { section: sectionId, item } = target;
    if (item) {
      const entry = draft.sections.find(({ id }) => id === sectionId);
      if (entry?.kind === "assurances" || entry?.kind === "guide") update({ ...entry, items: entry.items.filter(({ id }) => id !== item) });
      else if (entry && "items" in entry) update({ ...entry, items: entry.items.filter(({ id }) => id !== item) });
    } else {
      const sections = draft.sections.filter(({ id }) => id !== sectionId);
      setDraft({ ...draft, sections });
      setActive(sections[Math.min(index, sections.length - 1)]?.id);
    }
    setTarget(undefined);
  }

  function move(direction: -1 | 1) {
    const next = index + direction;
    if (index < 0 || next < 0 || next >= draft.sections.length) return;
    const sections = [...draft.sections];
    [sections[index], sections[next]] = [sections[next], sections[index]];
    setDraft({ ...draft, sections });
  }

  const [editorVersion, setEditorVersion] = useState(0);
  function discard() {
    if (!confirm(`Discard changes to ${pageName}?`)) return;
    const value = saved<FestivalSettings>();
    if (value) {
      setDraft(value);
      setActive(value.sections.find(({ id }) => id === active)?.id ?? value.sections[0]?.id);
    }
    setError("");
    setEditorVersion((version) => version + 1);
  }

  return <>
    {guard}
    <div inert={!!target}>
      <div className="pagehead">
        <h2>{pageName}</h2>
        <span className="headtools">
          <a className="btn-link" href={`/pages/${handle}`} target="_blank" rel="noreferrer">View storefront</a>
          {canManage && dirty && <button type="button" onClick={discard} disabled={!!working}>Discard</button>}
          {canManage && <button type="button" className="primary" onClick={() => void save()} disabled={!!working || !dirty}>{working === "save" ? "Saving..." : "Save"}</button>}
        </span>
      </div>
      <p className="muted" role="status">{working === "upload" ? "Uploading image..." : dirty ? "Unsaved changes" : "Changes apply in every market."}</p>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="pf-wrap">
        <nav className="pf-nav rakhi-admin-nav" aria-label={`${pageName} sections`}>
          <Link className="pf-nav-link" href={preferences}>Preferences</Link>
          {draft.sections.map((entry) => (
            <button type="button" key={entry.id} className={entry.id === active ? "on" : ""} aria-current={entry.id === active ? "true" : undefined} onClick={() => setActive(entry.id)}>
              <span>{sectionLabel(entry)}</span>{!entry.visible && <small>Hidden</small>}
            </button>
          ))}
        </nav>
        <div className="pf-main">
          {section && (
            <section key={section.id} className="card pf-sec" ref={editor}>
              <header className="rakhi-admin-header">
                <div><h3>{sectionLabel(section)}</h3><p>{section.visible ? "Visible on the storefront" : "Hidden on the storefront"}</p></div>
                <Switch checked={section.visible} disabled={!canManage || !!working} label={`Show ${sectionLabel(section)}`} onChange={(visible) => update({ ...section, visible })} />
              </header>
              <fieldset className="rakhi-admin-fields" disabled={!canManage || !!working}>
                <SectionFields section={section} handle={handle} update={update} upload={upload} readOnly={!canManage || !!working}
                  reset={`${reset}:${editorVersion}:${section.id}`}
                  removeItem={(item, label) => setTarget({ section: section.id, item, label })} />
                <div className="rakhi-admin-actions">
                  <button type="button" onClick={() => move(-1)} disabled={index === 0}>Move up</button>
                  <button type="button" onClick={() => move(1)} disabled={index === draft.sections.length - 1}>Move down</button>
                  <button type="button" className="rm" onClick={() => setTarget({ section: section.id, label: sectionLabel(section) })}>Delete section</button>
                </div>
              </fieldset>
            </section>
          )}
          {canManage && (
            <section className="card pf-sec">
              <header><h3>Add section</h3></header>
              <fieldset className="rakhi-admin-fields rakhi-admin-add" disabled={!!working || draft.sections.length >= 20}>
                <label className="field"><span>Section type</span>
                  <select value={kind} onChange={(event) => setKind(event.target.value as FestivalSection["kind"])}>
                    {available.map((value) => <option key={value} value={value}>{sectionTypes[value]}</option>)}
                  </select>
                </label>
                <button type="button" onClick={() => {
                  const added = createSection(kind, handle);
                  setDraft({ ...draft, sections: [...draft.sections, added] });
                  setActive(added.id);
                  requestAnimationFrame(() => editor.current?.scrollIntoView({ block: "start" }));
                }}>Add section</button>
              </fieldset>
              {draft.sections.length >= 20 && <p className="muted">This page supports up to 20 sections.</p>}
            </section>
          )}
          {!section && <p className="muted">There are no sections on this page.</p>}
        </div>
      </div>
    </div>
    {target && <Modal
      title={target.item ? "Remove item?" : "Delete section?"}
      onClose={() => setTarget(undefined)}
      dismissOnScrim={false}
      footer={<>
        <button type="button" autoFocus onClick={() => setTarget(undefined)}>Cancel</button>
        <button type="button" className="rakhi-admin-danger" onClick={remove}>{target.item ? "Remove item" : "Delete section"}</button>
      </>}
    >
      <p>Remove <strong>{target.label}</strong> from {pageName}?</p>
      <p>The removal takes effect when you save the page.</p>
    </Modal>}
  </>;
}

export function FestivalPageEditor({ handle }: { handle: FestivalPageHandle }) {
  const path = "/online-store/preferences/" + handle;
  const pageName = festivalPageNames[handle];
  const { data, error, reload } = useApi<FestivalSettings>(path);
  const { can } = useCan();
  if (data) return <Editor key={handle} initial={data} canManage={can("online_store.manage")} handle={handle} path={path} />;
  return <>
    <div className="pagehead"><h2>{pageName}</h2><Link className="btn-link" href={preferences}>Preferences</Link></div>
    {error ? <div className="error" role="alert">{error} <button type="button" onClick={reload}>Try again</button></div> : <p role="status">Loading {pageName}...</p>}
  </>;
}
