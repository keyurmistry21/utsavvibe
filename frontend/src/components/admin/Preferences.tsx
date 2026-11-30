"use client";

import { toast } from "@/lib/toast";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { defaultStorefrontLogos } from "@/lib/brand";
import { maxLen, required } from "@/lib/validators";
import { FieldError, useValidation } from "./validation";
import { useApi } from "./hooks";
import { useDirty, useUnsavedGuard } from "./unsaved";
import { MenuCard, urlErr, type Item } from "./Menus";
import { Switch } from "./Switch";

type LogoSlot = keyof typeof defaultStorefrontLogos;
const logoFields = { headerLogo: "Header logo image", footerLogo: "Footer logo image" } as const;
const SECTIONS = [["pf-store", "Storefront"], ["pf-logos", "Logos"], ["pf-seo", "Search results"], ["pf-popup", "Pop-up"], ["pf-header", "Header menu"], ["pf-footer", "Footer menu"]] as const;
const logoSlots = ["headerLogo", "footerLogo"] as const;

type Prefs = { headerLogo: string; footerLogo: string; storeName: string; announcement: string; tagline: string; metaTitle: string; metaDescription: string; publicUrl: string; headerMenu: Item[]; footerMenu: Item[]; popup: { enabled: boolean; title: string; text: string } };

export function Preferences() {
  const { data, error } = useApi<Prefs>("/online-store/preferences");
  const [p, setP] = useState<Prefs | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<LogoSlot | null>(null);
  const [uploadError, setUploadError] = useState("");
  const busy = saving || uploading !== null;
  useEffect(() => { if (data) setP(data); }, [data]);
  const menuErrors: Record<string, string> = {};
  (["header", "footer"] as const).forEach((k) => (p?.[k === "header" ? "headerMenu" : "footerMenu"] ?? []).forEach((it, i) => {
    menuErrors[`${k}-l${i}`] = it.label.trim() ? (it.label.length > 60 ? "Keep it under 60 characters" : "") : "Enter a label";
    menuErrors[`${k}-u${i}`] = urlErr(it.url);
    (it.children ?? []).forEach((c, j) => { menuErrors[`${k}-sl${i}-${j}`] = c.label.trim() ? (c.label.length > 60 ? "Keep it under 60 characters" : "") : "Enter a label"; menuErrors[`${k}-su${i}-${j}`] = urlErr(c.url); });
  }));
  const val = useValidation({
    ...menuErrors,
    storeName: p ? required(p.storeName, "Enter a store name") || maxLen(p.storeName, 60, "The store name") : "",
    publicUrl: p && p.publicUrl.trim() && !/^https?:\/\/[^\s/]+(:\d+)?\/?$/.test(p.publicUrl.trim()) ? "Use a full address like https://utsavvibe.com" : "",
    announcement: p ? maxLen(p.announcement, 200, "The announcement") : "",
    tagline: p ? maxLen(p.tagline, 160, "The tagline") : "",
    metaTitle: p ? maxLen(p.metaTitle, 70, "The title") : "",
    metaDescription: p ? maxLen(p.metaDescription, 320, "The description") : "",
  });
  const { dirty, markSaved, saved } = useDirty(p, !!p);
  const uploadLogo = async (slot: LogoSlot, file: File) => {
    setUploadError("");
    setMsg(null);
    if (file.size > 5 * 1024 * 1024) {
      setUploadError("Choose a logo image that is 5 MB or smaller.");
      return;
    }
    setUploading(slot);
    try {
      const response = await fetch("/api/admin/online-store/preferences/logos", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/octet-stream" },
        body: file,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.url !== "string") throw new Error(result?.error ?? "Could not upload the logo");
      setP((current) => current && { ...current, [slot]: result.url });
    } catch (e) {
      setUploadError(`${logoFields[slot]}: ${(e as Error).message}`);
    } finally {
      setUploading(null);
    }
  };
  const discard = () => { if (!confirm("Discard your changes and go back to the saved version?")) return; const v = saved<Prefs>(); if (v) setP(v); setMsg(null); val.reset(); toast.info("Changes discarded"); };
  const save = async (): Promise<boolean> => {
    if (!p || busy || !val.submit()) return false;
    setSaving(true); setMsg(null);
    let ok = false;
    try {
      const clean = (m: Item[]) => m.map((x) => ({ label: x.label.trim(), url: x.url.trim(), ...(x.children?.length ? { children: x.children.map((c) => ({ label: c.label.trim(), url: c.url.trim() })) } : {}) }));
      await api("/online-store/preferences", { method: "PUT", json: { ...p, headerMenu: clean(p.headerMenu), footerMenu: clean(p.footerMenu) } }); setMsg({ ok: true, text: "Preferences saved. Storefront changes may take a short time to appear." }); markSaved(); toast.success("Preferences saved"); ok = true; }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setSaving(false);
    return ok;
  };
  const { guard } = useUnsavedGuard(dirty, save);
  const { data: pages } = useApi<{ handle: string; title: string; visible: boolean }[]>("/online-store/pages");
  const { data: colls } = useApi<{ handle: string; title: string; visible: boolean }[]>("/collections");
  const quick = [
    { label: "Blog", url: "/blog" },
    { label: "All collections", url: "/collections" },
    ...(colls ?? []).filter((x) => x.visible).map((x) => ({ label: x.title, url: `/collections/${x.handle}` })),
    ...(pages ?? []).filter((x) => x.visible).map((x) => ({ label: x.title, url: `/pages/${x.handle}` })),
  ];
  const f = (k: "storeName" | "publicUrl" | "announcement" | "tagline" | "metaTitle" | "metaDescription", label: string, hint?: string, area = false, max?: number) => p && (
    <div className="field"><label htmlFor={`pf-${k}`}>{label}{max ? <span className={`pf-count ${p[k].length > max * .9 ? "warn" : ""}`}>{p[k].length}/{max}</span> : null}</label>
      {area
        ? <textarea id={`pf-${k}`} rows={3} value={p[k]} onChange={(e) => setP({ ...p, [k]: e.target.value })} {...val.props(k)} />
        : <input id={`pf-${k}`} value={p[k]} onChange={(e) => setP({ ...p, [k]: e.target.value })} {...val.props(k)} />}
      {hint && <div className="muted">{hint}</div>}
      <FieldError k={k} msg={val.err(k)} />
    </div>
  );

  // section navigation: highlight the section being read
  const [active, setActive] = useState<string>(SECTIONS[0][0]);
  const spy = useRef<IntersectionObserver | null>(null);
  useEffect(() => {
    if (!p) return;
    spy.current?.disconnect();
    const io = new IntersectionObserver((es) => { const hit = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]; if (hit) setActive(hit.target.id); }, { rootMargin: "-10% 0px -70% 0px" });
    SECTIONS.forEach(([id]) => { const el = document.getElementById(id); if (el) io.observe(el); });
    spy.current = io;
    return () => io.disconnect();
  }, [!!p]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (id: string) => { setActive(id); document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); };

  const free = "Free shipping on orders over £99";
  const headLogo = p ? p.headerLogo || defaultStorefrontLogos.headerLogo : "";
  const footLogo = p ? p.footerLogo || defaultStorefrontLogos.footerLogo : "";
  const host = p ? (p.publicUrl.trim() || "utsavvibe.com").replace(/^https?:\/\//, "").replace(/\/$/, "") : "";
  const title = p ? (p.metaTitle.trim() || p.storeName) : "";
  const dirtyTag = (id: string) => (id === "pf-store" && p && data && (p.storeName !== data.storeName || p.tagline !== data.tagline || p.publicUrl !== data.publicUrl || p.announcement !== data.announcement)) || (id === "pf-logos" && p && data && (p.headerLogo !== data.headerLogo || p.footerLogo !== data.footerLogo)) || (id === "pf-seo" && p && data && (p.metaTitle !== data.metaTitle || p.metaDescription !== data.metaDescription)) || (id === "pf-popup" && p && data && JSON.stringify(p.popup) !== JSON.stringify(data.popup)) || (id === "pf-header" && p && data && JSON.stringify(p.headerMenu) !== JSON.stringify(data.headerMenu)) || (id === "pf-footer" && p && data && JSON.stringify(p.footerMenu) !== JSON.stringify(data.footerMenu));

  return (
    <>
      {guard}
      <div className="pagehead">
        <h2>Preferences</h2>
        <span className="headtools"><a className="btn-link" href="/uk" target="_blank" rel="noreferrer">View store ↗</a>{p && <button className="primary" disabled={busy} onClick={save}>{saving ? "Saving…" : "Save"}</button>}</span>
      </div>
      {error && <div className="error">{error}</div>}
      {msg && !msg.ok && <div role="alert" className="error">{msg.text}</div>}
      {!p && !error && <div className="pf-wrap"><div className="pf-skel" /><div className="pf-skel tall" /></div>}
      {p && (
        <div className="pf-wrap">
          <nav className="pf-nav" aria-label="Sections">
            {SECTIONS.map(([id, label]) => <button key={id} className={active === id ? "on" : ""} onClick={() => go(id)}>{label}{dirtyTag(id) && <i title="Unsaved changes" />}</button>)}
          </nav>

          <div className="pf-main">
            <section className="pf-live" aria-label="Live preview of your storefront header">
              <div className="pf-live-h"><b>Live preview</b><span>Updates as you type</span></div>
              <div className="pf-pv">
                <div className="pf-pv-ann">{p.announcement.trim() || free}</div>
                <div className="pf-pv-head">
                  <img src={headLogo} alt="" />
                  <ul>{p.headerMenu.slice(0, 7).map((m, i) => <li key={i}>{m.label || "…"}{!!m.children?.length && <svg viewBox="0 0 10 6" aria-hidden><path d="M1 1l4 4 4-4" /></svg>}</li>)}</ul>
                  <span className="pf-pv-ico" aria-hidden><i /><i /><i /></span>
                </div>
              </div>
            </section>

            <section id="pf-store" className="card pf-sec">
              <header><h3>Storefront</h3><p>The basics customers see on every page.</p></header>
              <div className="pf-grid2">
                {f("storeName", "Store name", "Shown in the header, footer and browser tab.", false, 60)}
                {f("tagline", "Footer tagline", undefined, false, 160)}
              </div>
              {f("publicUrl", "Public store URL", "The address customers use, like https://utsavvibe.com. QR codes on labels open product pages here, so phones must be able to reach it. Leave empty to use the address you are browsing.")}
              {f("announcement", "Announcement bar", "Leave empty to show the free-shipping message for the customer's market.", false, 200)}
            </section>

            <section id="pf-logos" className="card pf-sec">
              <header><h3>Storefront logos</h3><p>JPG, PNG, WebP or GIF up to 5 MB. Save to update the storefront.</p></header>
              <div className="pf-logos">
                {logoSlots.map((slot) => (
                  <div className="pf-logo" key={slot}>
                    <label className="pf-logo-h" htmlFor={slot}>{logoFields[slot]}</label>
                    <label htmlFor={slot} className={`pf-logo-pad ${slot === "footerLogo" ? "dark" : ""} ${uploading === slot ? "busy" : ""}`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const file = e.dataTransfer.files?.[0]; if (file && !busy) void uploadLogo(slot, file); }}>
                      <img src={p[slot] || defaultStorefrontLogos[slot]} alt={`${logoFields[slot]} preview`} />
                      <span className="pf-logo-over">{uploading === slot ? "Uploading…" : "Click or drop an image to replace"}</span>
                    </label>
                    <div className="pf-logo-act">
                      <input id={slot} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden disabled={busy} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void uploadLogo(slot, file); }} />
                      <span className="muted">{p[slot] ? "Custom logo" : "Default logo"}</span>
                      {p[slot] && <button type="button" disabled={busy} onClick={() => { setMsg(null); setP((current) => current && { ...current, [slot]: "" }); }}>Use default</button>}
                    </div>
                  </div>
                ))}
              </div>
              {uploadError && <div role="alert" className="error">{uploadError}</div>}
            </section>

            <section id="pf-seo" className="card pf-sec">
              <header><h3>Home page title and description</h3><p>What search engines show for your store's home page.</p></header>
              <div className="pf-serp" aria-label="Search result preview">
                <small>{host}</small>
                <b>{title || "Your store name"}</b>
                <span>{p.metaDescription.trim() || "Add a short description so people know what you sell before they click."}</span>
              </div>
              {f("metaTitle", "Title tag", "Aim for 50 to 60 characters.", false, 70)}
              {f("metaDescription", "Meta description", "Aim for 120 to 160 characters.", true, 320)}
            </section>

            <section id="pf-popup" className="card pf-sec">
              <header><h3>Pop-up message</h3><p>Shown once to each visitor, for example a festival greeting. It shows again when you change the text.</p></header>
              <div className="pf-toggle"><Switch checked={p.popup?.enabled ?? false} onChange={(enabled) => setP({ ...p, popup: { ...(p.popup ?? { title: "", text: "" }), enabled } })} label="Show the pop-up" /><b>{p.popup?.enabled ? "Showing the pop-up" : "Pop-up is off"}</b></div>
              <div className="pf-grid2 pf-popup">
                <div>
                  <div className="field"><label htmlFor="pp-t">Title<span className="pf-count">{(p.popup?.title ?? "").length}/120</span></label><input id="pp-t" maxLength={120} value={p.popup?.title ?? ""} onChange={(e) => setP({ ...p, popup: { ...(p.popup ?? { enabled: false, text: "" }), title: e.target.value } })} /></div>
                  <div className="field"><label htmlFor="pp-x">Message<span className="pf-count">{(p.popup?.text ?? "").length}/1000</span></label><textarea id="pp-x" rows={5} maxLength={1000} value={p.popup?.text ?? ""} onChange={(e) => setP({ ...p, popup: { ...(p.popup ?? { enabled: false, title: "" }), text: e.target.value } })} /><div className="muted">Leave a blank line between paragraphs.</div></div>
                </div>
                <div className={`pf-pop ${p.popup?.enabled ? "" : "off"}`} aria-hidden>
                  <div className="pf-pop-card"><span className="x">×</span><b>{p.popup?.title || "Pop-up title"}</b><p>{(p.popup?.text || "Your message appears here.").split(/\n\s*\n/)[0]}</p><span className="btn">Close</span></div>
                  {!p.popup?.enabled && <em>Off</em>}
                </div>
              </div>
            </section>

            <section id="pf-header"><MenuCard id="header" title="Header menu" hint="Links across the top of every storefront page. A link of / is the shop home. Add drop-down links under an item to show a menu when visitors point at it." items={p.headerMenu} onChange={(headerMenu) => setP({ ...p, headerMenu })} val={val} quick={quick} subs /></section>
            <section id="pf-footer">
              <div className="pf-pv foot" aria-label="Footer preview"><img src={footLogo} alt="" /><p>{p.tagline || "Your tagline"}</p><ul>{p.footerMenu.slice(0, 8).map((m, i) => <li key={i}>{m.label || "…"}</li>)}</ul></div>
              <MenuCard id="footer" title="Footer menu" hint="Links at the bottom of every page. Good for policies and contact." items={p.footerMenu} onChange={(footerMenu) => setP({ ...p, footerMenu })} val={val} quick={quick} />
            </section>
          </div>

          <div className={`pf-bar ${dirty ? "on" : ""}`} role="region" aria-label="Unsaved changes">
            <span><i />You have unsaved changes</span>
            <button disabled={busy} onClick={discard}>Discard</button>
            <button className="primary" disabled={busy} onClick={save}>{saving ? "Saving…" : "Save changes"}</button>
          </div>
        </div>
      )}
    </>
  );
}
