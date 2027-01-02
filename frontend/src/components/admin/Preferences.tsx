"use client";

import { defaultOpeningTitle, defaultZones, openingInstant, type Opening } from "@/lib/opening";
import { useAdminMarket } from "@/lib/adminMarket";
import { OpeningTimer, OpeningTitle } from "../store/SitePopup";

import Link from "next/link";
import { HomeEditor } from "./HomeEditor";
import type { FooterContent, HomeContent } from "@/lib/store";
import { htmlToText } from "@/lib/text";
import { RichTextEditor } from "./RichTextEditor";
import { toast } from "@/lib/toast";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { defaultStorefrontLogos } from "@/lib/brand";
import { email, maxLen, phone, required } from "@/lib/validators";
import { FieldError, useValidation } from "./validation";
import { useApi } from "./hooks";
import { useDirty, useUnsavedGuard } from "./unsaved";
import { SoldBadgeView, DEFAULT_SOLD } from "../store/SoldBadge";
import type { SoldBadgeCfg } from "@/lib/store";
import { Select } from "../Select";
import { MenuCard, urlErr, type Item, type Sugg } from "./Menus";
import { Switch } from "./Switch";

type LogoSlot = keyof typeof defaultStorefrontLogos;
const logoFields = { favicon: "Favicon (browser tab icon)", headerLogo: "Header logo image", footerLogo: "Footer logo image" } as const;
function localDateTime(iso: string) {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

const SECTIONS = [["pf-store", "Storefront"], ["pf-logos", "Logos & favicon"], ["pf-home", "Home page"], ["pf-sold", "Sold badge"], ["pf-seo", "Search results"], ["pf-popup", "Pop-up"], ["pf-header", "Header menu"], ["pf-footer", "Footer menu"]] as const;
const logoSlots = ["headerLogo", "footerLogo", "favicon"] as const;
const footerLinks = [["instagramUrl", "Instagram link"], ["whatsappUrl", "WhatsApp link"]] as const;
const footerHtmlLimit = 12_000;
const emptyFooter: FooterContent = { html: "", instagramUrl: "", whatsappUrl: "", addresses: [], email: "", phone: "" };

const socialLinkError = (value: string) => {
  const url = value.trim();
  return maxLen(url, 500, "The link") || (url && (!/^https:\/\/\S+$/i.test(url) || !URL.canParse(url))
    ? "Enter a full HTTPS address"
    : "");
};

type Prefs = { home: HomeContent; soldBadge: SoldBadgeCfg; favicon: string; headerLogo: string; footerLogo: string; storeName: string; announcement: string; tagline: string; metaTitle: string; metaDescription: string; publicUrl: string; headerMenu: Item[]; footerMenu: Item[]; footerContent: FooterContent; popup: { enabled: boolean; title: string; text: string } & import("@/lib/opening").PopupSchedule };

export function Preferences() {
  const { markets, market } = useAdminMarket();
  const sampleMarket = markets.find(m => m.code === market) ?? markets[0];
  const { data, error } = useApi<Prefs>("/online-store/preferences");
  const [p, setP] = useState<Prefs | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [footerReset, setFooterReset] = useState(0);
  const [uploading, setUploading] = useState<LogoSlot | null>(null);
  const [uploadError, setUploadError] = useState("");
  const busy = saving || uploading !== null;
  useEffect(() => { if (data) setP({ ...data, home: data.home ?? { slides: [], showcases: [] }, soldBadge: { ...DEFAULT_SOLD, ...(data.soldBadge ?? {}) }, footerContent: { ...emptyFooter, ...data.footerContent } }); }, [data]);
  const [badgeUp, setBadgeUp] = useState(false);
  const setBadge = (patch: Partial<SoldBadgeCfg>) => setP((c) => c && { ...c, soldBadge: { ...c.soldBadge, ...patch } });
  const uploadBadge = async (file: File) => {
    setUploadError(""); setMsg(null);
    if (file.size > 5 * 1024 * 1024) { setUploadError("Choose an image that is 5 MB or smaller."); return; }
    setBadgeUp(true);
    try {
      const response = await fetch("/api/admin/online-store/preferences/logos", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/octet-stream" }, body: file });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.url !== "string") throw new Error(result?.error ?? "Could not upload the image");
      setBadge({ style: "custom", imageUrl: result.url });
    } catch (e) { setUploadError(`Sold badge: ${(e as Error).message}`); } finally { setBadgeUp(false); }
  };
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
    footerHtml: p ? maxLen(p.footerContent.html, footerHtmlLimit, "The footer text") : "",
    instagramUrl: p ? socialLinkError(p.footerContent.instagramUrl) : "",
    whatsappUrl: p ? socialLinkError(p.footerContent.whatsappUrl) : "",
    footerEmail: p ? email(p.footerContent.email) || maxLen(p.footerContent.email, 254, "The email address") : "",
    footerPhone: p ? phone(p.footerContent.phone) || maxLen(p.footerContent.phone, 45, "The phone number") : "",
    ...Object.fromEntries((p?.footerContent.addresses ?? []).map((address, index) => [
      `footerAddress-${index}`, required(htmlToText(address), "Enter an address") || maxLen(htmlToText(address), 400, "The address") || maxLen(address, footerHtmlLimit, "The formatted address"),
    ])),
    metaTitle: p ? maxLen(p.metaTitle, 70, "The title") : "",
    metaDescription: p ? maxLen(p.metaDescription, 320, "The description") : "",
  });
  const { dirty, markSaved, saved } = useDirty(p, !!p);
  const editFooter = (patch: Partial<FooterContent>) =>
    setP((current) => current && { ...current, footerContent: { ...current.footerContent, ...patch } });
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
  const discard = () => { if (!confirm("Discard your changes and go back to the saved version?")) return; const v = saved<Prefs>(); if (v) { setP(v); setFooterReset((n) => n + 1); } setMsg(null); val.reset(); toast.info("Changes discarded"); };
  const save = async (): Promise<boolean> => {
    if (!p || busy || !val.submit()) return false;
    if (p.popup?.byMarket && Object.values(p.popup.openings ?? {}).some(entry => entry.local && !openingInstant(entry))) {
      setMsg({ ok: false, text: "Choose a valid local opening time for each scheduled market." });
      return false;
    }
    setSaving(true); setMsg(null);
    let ok = false;
    try {
      const clean = (m: Item[]) => m.map((x) => ({ label: x.label.trim(), url: x.url.trim(), ...(x.children?.length ? { children: x.children.map((c) => ({ label: c.label.trim(), url: c.url.trim() })) } : {}) }));
      const result = await api<Prefs>("/online-store/preferences", {
        method: "PUT", json: { ...p, headerMenu: clean(p.headerMenu), footerMenu: clean(p.footerMenu) },
      });
      if (result.footerContent) {
        const footerContent = { ...emptyFooter, ...result.footerContent };
        setP((current) => current && { ...current, footerContent });
        if (footerContent.html !== p.footerContent.html || JSON.stringify(footerContent.addresses) !== JSON.stringify(p.footerContent.addresses)) {
          setFooterReset((n) => n + 1);
        }
        markSaved({ ...p, footerContent });
      } else {
        markSaved();
      }
      setMsg({ ok: true, text: "Preferences saved. Storefront changes may take a short time to appear." });
      toast.success("Preferences saved");
      ok = true;
    }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setSaving(false);
    return ok;
  };
  const { guard } = useUnsavedGuard(dirty, save);
  const { data: pages } = useApi<{ handle: string; title: string; visible: boolean }[]>("/online-store/pages");
  const { data: colls } = useApi<{ handle: string; title: string; visible: boolean }[]>("/collections/options");
  const quick = [
    { label: "Blog", url: "/blog" },
    { label: "All collections", url: "/collections" },
    ...(colls ?? []).filter((x) => x.visible).map((x) => ({ label: x.title, url: `/collections/${x.handle}` })),
    ...(pages ?? []).filter((x) => x.visible).map((x) => ({ label: x.title, url: `/pages/${x.handle}` })),
  ];
  const { data: posts } = useApi<{ handle: string; title: string; published: boolean }[]>("/blog/posts");
  const POLICY_LINKS = [["refund", "Return and refund policy"], ["privacy", "Privacy policy"], ["terms", "Terms of service"], ["shipping", "Shipping policy"], ["contact", "Contact information"], ["legal", "Legal notice"], ["cancellation", "Purchase options cancellation policy"]];
  const suggest: Sugg[] = [
    { label: "Home", url: "/", group: "Shop" }, { label: "Blog", url: "/blog", group: "Blog" }, { label: "All collections", url: "/collections", group: "Collections" }, { label: "Celebration gallery", url: "/celebrations", group: "Gallery" }, { label: "Search", url: "/search", group: "Shop" }, { label: "Track your order", url: "/track-order", group: "Shop" },
    ...(colls ?? []).map((x) => ({ label: x.title, url: `/collections/${x.handle}`, group: "Collections" })),
    ...(pages ?? []).map((x) => ({ label: x.title, url: `/pages/${x.handle}`, group: "Pages" })),
    ...(posts ?? []).filter((x) => x.published).map((x) => ({ label: x.title, url: `/blog/${x.handle}`, group: "Blog" })),
    ...POLICY_LINKS.map(([k, t]) => ({ label: t, url: `/policies/${k}`, group: "Policies" })),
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
  const savedPrefs = saved<Prefs>();
  const dirtyTag = (id: string) => (id === "pf-home" && p && data && JSON.stringify(p.home) !== JSON.stringify(data.home ?? { slides: [], showcases: [] })) || (id === "pf-sold" && p && data && JSON.stringify(p.soldBadge) !== JSON.stringify(data.soldBadge)) || (id === "pf-store" && p && data && (p.storeName !== data.storeName || p.tagline !== data.tagline || p.publicUrl !== data.publicUrl || p.announcement !== data.announcement)) || (id === "pf-logos" && p && data && (p.favicon !== data.favicon || p.headerLogo !== data.headerLogo || p.footerLogo !== data.footerLogo)) || (id === "pf-seo" && p && data && (p.metaTitle !== data.metaTitle || p.metaDescription !== data.metaDescription)) || (id === "pf-popup" && p && data && JSON.stringify(p.popup) !== JSON.stringify(data.popup)) || (id === "pf-header" && p && data && JSON.stringify(p.headerMenu) !== JSON.stringify(data.headerMenu)) || (id === "pf-footer" && p && savedPrefs && (JSON.stringify(p.footerMenu) !== JSON.stringify(savedPrefs.footerMenu) || JSON.stringify(p.footerContent) !== JSON.stringify(savedPrefs.footerContent)));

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
            {SECTIONS.map(([id, label]) => (
              <div className="pf-nav-item" key={id}>
                <button className={active === id ? "on" : ""} onClick={() => go(id)}>{label}{dirtyTag(id) && <i title="Unsaved changes" />}</button>
                {id === "pf-home" && <Link className="pf-nav-link" href="/admin/online-store/preferences/products">Product pages (filters, cards, detail)</Link>}
              </div>
            ))}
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
                {f("tagline", "Store tagline", "Used as the homepage search description when no description is set.", false, 160)}
              </div>
              {f("publicUrl", "Public store URL", "The address customers use, like https://utsavvibe.com. QR codes on labels open product pages here, so phones must be able to reach it. Leave empty to use the address you are browsing.")}
              {f("announcement", "Announcement bar", "Leave empty to show the free-shipping message for the customer's market.", false, 200)}
            </section>

            <section id="pf-logos" className="card pf-sec">
              <header><h3>Storefront logos and favicon</h3><p>JPG, PNG, WebP or GIF up to 5 MB. For the favicon, use a square image, ideally 512 x 512 pixels. Save to update the storefront.</p></header>
              <div className="pf-logos">
                {logoSlots.map((slot) => (
                  <div className="pf-logo" key={slot}>
                    <label className="pf-logo-h" htmlFor={slot}>{logoFields[slot]}</label>
                    <label htmlFor={slot} className={`pf-logo-pad ${slot === "footerLogo" ? "dark" : ""} ${uploading === slot ? "busy" : ""}`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const file = e.dataTransfer.files?.[0]; if (file && !busy) void uploadLogo(slot, file); }}>
                      <img style={slot === "favicon" ? { width: 48, height: 48, objectFit: "contain" } : undefined} src={p[slot] || defaultStorefrontLogos[slot]} alt={`${logoFields[slot]} preview`} />
                      <span className="pf-logo-over">{uploading === slot ? "Uploading…" : "Click or drop an image to replace"}</span>
                    </label>
                    <div className="pf-logo-act">
                      <input id={slot} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden disabled={busy} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void uploadLogo(slot, file); }} />
                      <span className="muted">{p[slot] ? "Custom" : "Default"} {slot === "favicon" ? "favicon" : "logo"}</span>
                      {p[slot] && <button type="button" disabled={busy} onClick={() => { setMsg(null); setP((current) => current && { ...current, [slot]: "" }); }}>Use default</button>}
                    </div>
                  </div>
                ))}
              </div>
              {uploadError && <div role="alert" className="error">{uploadError}</div>}
            </section>

            <section id="pf-home" className="card pf-sec">
              <header><h3>Home page</h3><p>Change the slider and the picture sections without touching code: text, buttons, pictures and where each one links. Press Save at the bottom to publish.</p></header>
              <HomeEditor value={p.home} onChange={(home) => setP({ ...p, home })} suggest={suggest.map((x) => x.url)} />
            </section>

            <section id="pf-sold" className="card pf-sec">
              <header><h3>Sold badge</h3><p>Shown on the product photo (shop cards and the product page) when every variant is sold out. The preview updates as you choose.</p></header>
              <div className="sbp">
                <div className="sbp-controls">
                  <div className="sbp-group">
                    <span className="sbp-h">Design</span>
                    <div className="sbp-sub">Trending</div>
                    <div className="sbp-styles" role="radiogroup" aria-label="Trending designs">
                      {([["glass", "Frosted glass"], ["sticker", "Sticker"], ["dot", "Live dot"], ["starburst", "Starburst"], ["outline", "Minimal outline"]] as const).map(([k, name]) => (
                        <button key={k} type="button" role="radio" aria-checked={p.soldBadge.style === k} className={p.soldBadge.style === k ? "on" : ""} onClick={() => setBadge({ style: k })}>{name}</button>
                      ))}
                    </div>
                    <div className="sbp-sub">Classic</div>
                    <div className="sbp-styles" role="radiogroup" aria-label="Classic designs">
                      {([["tag", "Tag"], ["ribbon", "Ribbon"], ["corner", "Corner"], ["stamp", "Stamp"], ["circle", "Seal"], ["banner", "Banner"], ["topbar", "Top bar"], ["diagonal", "Diagonal band"], ["ticket", "Ticket"], ["flag", "Hanging flag"], ["crossout", "Cross out"], ["frame", "Frame"], ["fade", "Centre text"], ["custom", "My image"]] as const).map(([k, name]) => (
                        <button key={k} type="button" role="radio" aria-checked={p.soldBadge.style === k} className={p.soldBadge.style === k ? "on" : ""} onClick={() => setBadge({ style: k })}>{name}</button>
                      ))}
                    </div>
                  </div>
                  {p.soldBadge.style !== "custom" && (
                    <div className="sbp-group">
                      <label className="sbp-h" htmlFor="sb-label">Text</label>
                      <input id="sb-label" maxLength={24} value={p.soldBadge.label} placeholder="Sold out" onChange={(e) => setBadge({ label: e.target.value })} />
                    </div>
                  )}
                  {p.soldBadge.style === "custom" && (
                    <div className="sbp-group">
                      <span className="sbp-h">Your image</span>
                      <input id="sb-file" type="file" accept="image/png,image/webp,image/jpeg,image/gif" hidden disabled={busy || badgeUp} onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (file) void uploadBadge(file); }} />
                      <div className="sbp-up">
                        {p.soldBadge.imageUrl && <img src={p.soldBadge.imageUrl} alt="Your badge" />}
                        <button type="button" disabled={busy || badgeUp} onClick={() => document.getElementById("sb-file")?.click()}>{badgeUp ? "Uploading…" : p.soldBadge.imageUrl ? "Replace image" : "Upload image"}</button>
                        {p.soldBadge.imageUrl && <button type="button" className="rm" onClick={() => setBadge({ imageUrl: "", style: "tag" })}>Remove</button>}
                      </div>
                      <span className="muted">A PNG with a transparent background looks best. Up to 5 MB.</span>
                    </div>
                  )}
                  <div className="sbp-row">
                    <div className="sbp-group">
                      <span className="sbp-h">Size</span>
                      <div className="sbp-seg" role="radiogroup" aria-label="Badge size">
                        {([["small", "S"], ["medium", "M"], ["large", "L"]] as const).map(([k, n]) => <button key={k} type="button" role="radio" aria-checked={p.soldBadge.size === k} className={p.soldBadge.size === k ? "on" : ""} onClick={() => setBadge({ size: k })}>{n}</button>)}
                      </div>
                    </div>
                    {!["banner", "stamp", "fade", "topbar", "diagonal", "crossout", "frame"].includes(p.soldBadge.style) && (
                      <div className="sbp-group">
                        <span className="sbp-h">Position</span>
                        <div className="sbp-pos" role="radiogroup" aria-label="Badge position">
                          {(["tl", "", "tr", "", "c", "", "bl", "", "br"] as const).map((k, i) => k
                            ? <button key={i} type="button" role="radio" aria-checked={p.soldBadge.position === k} aria-label={{ tl: "Top left", tr: "Top right", c: "Centre", bl: "Bottom left", br: "Bottom right" }[k]} className={p.soldBadge.position === k ? "on" : ""} onClick={() => setBadge({ position: k })} />
                            : <span key={i} />)}
                        </div>
                      </div>
                    )}
                  </div>
                  {p.soldBadge.style !== "custom" && (
                    <div className="sbp-group">
                      <span className="sbp-h">Colour</span>
                      <div className="sbp-colors" role="radiogroup" aria-label="Badge colour">
                        <button type="button" role="radio" aria-checked={!p.soldBadge.color} className={`auto ${!p.soldBadge.color ? "on" : ""}`} onClick={() => setBadge({ color: "" })}>Auto</button>
                        {["#c62828", "#1d1d1b", "#1f5f3f", "#c8962c", "#e91e63", "#1565c0", "#6a1b9a", "#ef6c00"].map((c) => <button key={c} type="button" role="radio" aria-checked={p.soldBadge.color === c} aria-label={c} className={p.soldBadge.color === c ? "on" : ""} style={{ background: c }} onClick={() => setBadge({ color: c })} />)}
                        <input type="color" aria-label="Custom colour" value={p.soldBadge.color || "#c62828"} onChange={(e) => setBadge({ color: e.target.value })} />
                      </div>
                    </div>
                  )}
                  <div className="sbp-group">
                    <span className="sbp-h">Photo behind the badge</span>
                    <div className="sbp-styles" role="radiogroup" aria-label="Photo effect">
                      {([["none", "Normal"], ["fade", "Faded"], ["gray", "Black & white"], ["blur", "Soft blur"]] as const).map(([k, n]) => <button key={k} type="button" role="radio" aria-checked={p.soldBadge.photo === k} className={p.soldBadge.photo === k ? "on" : ""} onClick={() => setBadge({ photo: k })}>{n}</button>)}
                    </div>
                  </div>
                </div>
                <div className="sbp-preview" aria-label="Preview of a sold-out product">
                  <span className="sbp-h">Preview</span>
                  <div className="sbp-card">
                    <div className="sbp-img"><img src="/theme/eco-friendly-lalbaugh-cha-raja-ganesh-murti-canada.webp" alt="" /><SoldBadgeView cfg={p.soldBadge} /></div>
                    <div className="sbp-t">Lalbaugcha Raja Ganesha</div>
                    <div className="sbp-p">£120.00</div>
                  </div>
                </div>
              </div>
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
              <div className="pf-toggle"><Switch checked={p.popup?.enabled ?? false} onChange={(enabled) => setP({ ...p, popup: { ...(p.popup ?? { title: "", text: "" }), enabled } })} label="Enable entire pop-up" /><b>Entire pop-up {p.popup?.enabled ? "ON" : "OFF"}</b></div>
              <div className="pf-grid2 pf-popup">
                <div>
                  {(p.popup?.byMarket || p.popup?.opensAt) && (
                    <div className="field">
                      <label htmlFor="pp-t">Countdown title<span className="pf-count">{(p.popup.openingTitle ?? defaultOpeningTitle).length}/120</span></label>
                      <input id="pp-t" maxLength={120} placeholder="No title or flag" value={p.popup.openingTitle ?? defaultOpeningTitle}
                        onChange={e => setP({ ...p, popup: { ...p.popup, openingTitle: e.target.value } })} />
                    </div>
                  )}
                  <div className="field"><label htmlFor="pp-regular">Title after countdown or without a date<span className="pf-count">{(p.popup?.title ?? "").length}/120</span></label><input id="pp-regular" maxLength={120} value={p.popup?.title ?? ""} onChange={(e) => setP({ ...p, popup: { ...(p.popup ?? { enabled: false, text: "" }), title: e.target.value } })} /></div>
                  <Switch label="Set opening times by market" checked={!!p.popup?.byMarket}
                    onChange={(byMarket) => setP({ ...p, popup: { ...(p.popup ?? { enabled: false, title: "", text: "" }), byMarket } })} />
                  <div className="muted">Only the title &quot;{defaultOpeningTitle}&quot; shows the market flag. Leave it blank to hide the heading.</div>
                  {p.popup?.byMarket ? <>
                    <p className="muted">Enter the local time in each selected zone. The regular announcement appears after the countdown or when the date is blank. Repeated daylight saving times use the first occurrence.</p>
                    {!markets.length && <p>No active markets available.</p>}
                    {markets.map(m => {
                      const code = m.code.toUpperCase();
                      const entry = p.popup.openings?.[code] ?? { local: "", zone: defaultZones[code] ?? "UTC" };
                      const update = (change: Partial<Opening>) => setP({ ...p, popup: { ...p.popup,
                        openings: { ...p.popup.openings, [code]: { ...entry, ...change } } } });
                      const instant = openingInstant(entry);
                      return <div key={code} className="field">
                        <label htmlFor={"zone-" + code}>{m.name} time zone</label>
                        <select id={"zone-" + code} value={entry.zone} onChange={e => update({ zone: e.target.value })}>
                          {Array.from(new Set(["UTC", entry.zone, ...Intl.supportedValuesOf("timeZone")])).map(zone =>
                            <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
                        </select>
                        <label htmlFor={"opening-" + code}>{m.name} opening time</label>
                        <input type="datetime-local" id={"opening-" + code} value={entry.local}
                          onChange={e => update({ local: e.target.value })} />
                        {instant ? <div style={{ textAlign: "center" }}><strong><OpeningTitle title={p.popup?.openingTitle} market={code} name={m.name} /></strong><OpeningTimer key={instant} opensAt={instant} preview /></div> :
                          entry.local && <span role="alert">This time does not exist in the selected zone.</span>}
                      </div>;
                    })}
                  </> : <div className="field">
                    <label htmlFor="pp-opening">Opening countdown (optional) &middot; {Intl.DateTimeFormat().resolvedOptions().timeZone}</label>
                    <input id="pp-opening" type="datetime-local"
                      value={p.popup?.opensAt ? localDateTime(p.popup.opensAt) : ""}
                      onChange={(e) => {
                        const value = e.target.value;
                        setP({ ...p, popup: { ...(p.popup ?? { enabled: false, title: "", text: "" }), opensAt: value ? new Date(value).toISOString() : undefined } });
                      }} />
                    <div className="muted">At opening time, the timer disappears and the regular announcement takes its place.</div>
                  </div>}
                  <div className="pf-toggle">
                    <Switch label="Show message" checked={p.popup?.showMessage !== false}
                      onChange={(showMessage) => setP({ ...p, popup: { ...(p.popup ?? { enabled: false, title: "", text: "" }), showMessage } })} />
                    <b>Show message</b>
                  </div>
                  <div className="field"><label htmlFor="pp-x">Message<span className="pf-count">{(p.popup?.text ?? "").length}/1000</span></label><textarea disabled={p.popup?.showMessage === false} id="pp-x" rows={5} maxLength={1000} value={p.popup?.text ?? ""} onChange={(e) => setP({ ...p, popup: { ...(p.popup ?? { enabled: false, title: "" }), text: e.target.value } })} /><div className="muted">{p.popup?.showMessage === false ? "Message hidden. Your text is saved when you save preferences." : "Leave a blank line between paragraphs."}</div></div>
                </div>
                <div className={`pf-pop ${p.popup?.enabled ? "" : "off"}`} aria-hidden>
                  <div className="pf-pop-card">{p.popup?.byMarket && <small>Preview without a countdown</small>}<span className="x">×</span><b>{!p.popup?.byMarket && p.popup?.opensAt ? <OpeningTitle title={p.popup?.openingTitle} market={sampleMarket?.code ?? ""} name={sampleMarket?.name ?? "Market"} /> : p.popup?.title || "Pop-up title"}</b>
                    {!p.popup?.byMarket && p.popup?.opensAt && <OpeningTimer opensAt={p.popup.opensAt} preview />}
                    {p.popup?.showMessage !== false && <p>{(p.popup?.text || "Your message appears here.").split(/\n\s*\n/)[0]}</p>}<span className="btn">Close</span></div>
                  {!p.popup?.enabled && <em>Off</em>}
                </div>
              </div>
            </section>

            <section id="pf-header"><MenuCard id="header" title="Header menu" hint="Links across the top of every storefront page. A link of / is the shop home. Add drop-down links under an item to show a menu when visitors point at it." items={p.headerMenu} onChange={(headerMenu) => setP({ ...p, headerMenu })} val={val} quick={quick} suggest={suggest} subs /></section>
            <section id="pf-footer">
              <div className="pf-pv foot" aria-label="Footer preview"><img src={footLogo} alt="" />{p.footerContent.html && <p>{htmlToText(p.footerContent.html)}</p>}<ul>{p.footerMenu.slice(0, 8).map((m, i) => <li key={i}>{m.label || "…"}</li>)}</ul></div>
              <MenuCard id="footer" title="Footer menu" hint="Links at the bottom of every page. Good for policies and contact." items={p.footerMenu} onChange={(footerMenu) => setP({ ...p, footerMenu })} val={val} quick={quick} suggest={suggest} />
              <section className="card pf-sec" aria-labelledby="pf-footer-content">
                <header><h3 id="pf-footer-content">Footer text and social links</h3><p>Shown beneath the footer logo. Clear a link to hide that icon.</p></header>
                <div className="field">
                  <label>Footer text</label>
                  <RichTextEditor
                    label="Footer text"
                    value={p.footerContent.html}
                    onChange={(html) => editFooter({ html })}
                    resetKey={`footer-${footerReset}`}
                    invalid={!!val.err("footerHtml")}
                    onBlur={() => val.touch("footerHtml")}
                    readOnly={busy}
                    placeholder="Write your footer text?"
                  />
                  <FieldError k="footerHtml" msg={val.err("footerHtml")} />
                </div>
                <div className="pf-grid2">
                  {footerLinks.map(([key, label]) => (
                    <div className="field" key={key}>
                      <label htmlFor={`pf-${key}`}>{label}</label>
                      <input id={`pf-${key}`} type="url" inputMode="url" value={p.footerContent[key]}
                        onChange={(event) => editFooter({ [key]: event.target.value })} disabled={busy} {...val.props(key)} />
                      <FieldError k={key} msg={val.err(key)} />
                    </div>
                  ))}
                </div>
                <section aria-labelledby="pf-footer-addresses">
                  <header><h3 id="pf-footer-addresses">Addresses and contact</h3><p>Shown in the Address column of the storefront footer.</p></header>
                  {p.footerContent.addresses.map((address, index) => {
                    const key = `footerAddress-${index}`;
                    return (
                      <div className="field" key={key}>
                        <label>Address {index + 1}</label>
                        <RichTextEditor
                          label={`Address ${index + 1}`}
                          value={address}
                          onChange={(html) => editFooter({ addresses: p.footerContent.addresses.map((line, i) => i === index ? html : line) })}
                          resetKey={`${key}-${footerReset}`}
                          invalid={!!val.err(key)}
                          onBlur={() => val.touch(key)}
                          readOnly={busy}
                          placeholder="Write the address"
                        />
                        <FieldError k={key} msg={val.err(key)} />
                        <button type="button" disabled={busy} aria-label={`Remove address ${index + 1}`} onClick={() => {
                          editFooter({ addresses: p.footerContent.addresses.filter((_, i) => i !== index) });
                          setFooterReset((n) => n + 1);
                          val.reset();
                        }}>Remove address</button>
                      </div>
                    );
                  })}
                  <div className="field">
                    <button type="button" disabled={busy} onClick={() => editFooter({ addresses: [...p.footerContent.addresses, ""] })}>Add address</button>
                  </div>
                  <div className="pf-grid2">
                    <div className="field">
                      <label htmlFor="footerEmail">Email address</label>
                      <input id="footerEmail" type="email" value={p.footerContent.email} disabled={busy} {...val.props("footerEmail")}
                        onChange={(event) => editFooter({ email: event.target.value })} />
                      <FieldError k="footerEmail" msg={val.err("footerEmail")} />
                    </div>
                    <div className="field">
                      <label htmlFor="footerPhone">Phone number</label>
                      <input id="footerPhone" type="tel" value={p.footerContent.phone} disabled={busy} {...val.props("footerPhone")}
                        onChange={(event) => editFooter({ phone: event.target.value })} />
                      <FieldError k="footerPhone" msg={val.err("footerPhone")} />
                    </div>
                  </div>
                </section>
              </section>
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
