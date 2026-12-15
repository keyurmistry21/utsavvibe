"use client";

import { useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useCan } from "@/lib/perms";
import {
  defaultStorefrontHeadingColor, headingLevels, storefrontBodySize, storefrontColors, storefrontFonts, storefrontHeadingSize,
  storefrontHexColor, type HeadingAppearance, type HeadingLevel, type StorefrontAppearance, type StorefrontColor, type StorefrontFont,
} from "@/lib/storefrontAppearance";
import { useApi } from "./hooks";
import { useDirty, useUnsavedGuard } from "./unsaved";

const path = "/settings/storefront-appearance";
const colorKeys = Object.keys(storefrontColors) as StorefrontColor[];

function ColorField({ label, value, fallback, onChange }: {
  label: string;
  value?: string;
  fallback: string;
  onChange: (value?: string) => void;
}) {
  const inputId = useId();
  return (
    <div className="field store-appearance-color">
      <label htmlFor={inputId}>{label}</label>
      <input id={inputId} value={value ?? ""} placeholder="Theme default" maxLength={7} spellCheck={false}
        onChange={(event) => onChange(event.currentTarget.value.trim() || undefined)} />
      <input type="color" aria-label={`Pick ${label.toLowerCase()}`}
        value={value && storefrontHexColor.test(value) ? value : fallback}
        onChange={(event) => onChange(event.currentTarget.value)} />
    </div>
  );
}

function FontField({ label, value, defaultLabel, onChange }: {
  label: string;
  value?: StorefrontFont;
  defaultLabel: string;
  onChange: (value?: StorefrontFont) => void;
}) {
  return (
    <label className="field">
      {label}
      <select value={value ?? ""} onChange={(event) => onChange((event.currentTarget.value || undefined) as StorefrontFont | undefined)}>
        <option value="">{defaultLabel}</option>
        {Object.entries(storefrontFonts).map(([font, { label }]) => <option key={font} value={font}>{label}</option>)}
      </select>
    </label>
  );
}

function SizeField({ label, value, range, onChange }: {
  label: string;
  value?: number;
  range: { min: number; max: number };
  onChange: (value?: number) => void;
}) {
  return (
    <label className="field">
      {label}
      <input type="number" min={range.min} max={range.max} step={1} placeholder="Theme default"
        value={value ?? ""} onChange={(event) => onChange(event.currentTarget.value ? event.currentTarget.valueAsNumber : undefined)} />
    </label>
  );
}

function luminance(color: string) {
  const channels = [1, 3, 5].map((index) => {
    const value = Number.parseInt(color.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function lowContrast(text: string, background: string) {
  if (!storefrontHexColor.test(text) || !storefrontHexColor.test(background)) return false;
  const a = luminance(text);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) < 4.5;
}

function contrastWarnings(settings: StorefrontAppearance) {
  const warnings = new Set<string>();
  for (const background of ["background", "surface"] as const) {
    const backgroundColor = settings[background] ?? storefrontColors[background].fallback;
    const backgroundLabel = background === "background" ? "page background" : "surface color";
    for (const text of ["text", "muted", "link"] as const) {
      if ((settings[background] || settings[text]) && lowContrast(settings[text] ?? storefrontColors[text].fallback, backgroundColor)) {
        warnings.add(`${storefrontColors[text].label} on the ${backgroundLabel}`);
      }
    }
    for (const level of headingLevels) {
      const override = settings[level]?.color ?? settings.headingColor;
      if ((settings[background] || override) && lowContrast(override ?? defaultStorefrontHeadingColor, backgroundColor)) {
        warnings.add(`${override && settings[level]?.color ? level.toUpperCase() : "Heading text"} on the ${backgroundLabel}`);
      }
    }
  }

  const accent = settings.accent ?? storefrontColors.accent.fallback;
  if ((settings.accent || settings.onAccent) && lowContrast(settings.onAccent ?? storefrontColors.onAccent.fallback, accent)) {
    warnings.add("Text on the brand accent");
  }
  const footerHeading = settings.h4?.color ?? settings.headingColor;
  if (footerHeading && lowContrast(footerHeading, accent)) warnings.add("H4 text on the footer background");
  return [...warnings];
}

function validate(settings: StorefrontAppearance) {
  for (const color of colorKeys) {
    if (settings[color] && !storefrontHexColor.test(settings[color])) return `${storefrontColors[color].label} needs a six-digit hex color, such as #202020.`;
  }
  if (settings.headingColor && !storefrontHexColor.test(settings.headingColor)) return "Heading text needs a six-digit hex color, such as #202020.";
  const validSize = (size: number | undefined, { min, max }: { min: number; max: number }) =>
    size === undefined || (Number.isInteger(size) && size >= min && size <= max);
  if (!validSize(settings.bodySize, storefrontBodySize)) return "Body font size must be a whole number between 14 and 26 px.";
  for (const level of headingLevels) {
    const heading = settings[level];
    const label = level.toUpperCase();
    if (heading?.color && !storefrontHexColor.test(heading.color)) return `${label} needs a six-digit hex color, such as #202020.`;
    if (!validSize(heading?.size, storefrontHeadingSize)) return `${label} font size must be a whole number between 12 and 96 px.`;
  }
  return "";
}

const bodyDefault = "Mukta, system-ui, sans-serif";
const sizeDefault: Record<HeadingLevel, number> = { h1: 40, h2: 32, h3: 26, h4: 22, h5: 18, h6: 16 };

// Resolve what a shopper would see, from the saved settings (or the theme defaults)
function look(s: StorefrontAppearance) {
  const col = (k: StorefrontColor) => s[k] && storefrontHexColor.test(s[k]!) ? s[k]! : storefrontColors[k].fallback;
  const heading = (level: HeadingLevel, cap = 96): CSSProperties => {
    const h = s[level];
    const color = h?.color ?? s.headingColor;
    const fam = h?.family ?? s.headingFamily;
    return {
      margin: 0, fontWeight: 700, lineHeight: 1.15,
      color: color && storefrontHexColor.test(color) ? color : defaultStorefrontHeadingColor,
      fontFamily: fam ? storefrontFonts[fam].stack : "Georgia, 'Times New Roman', serif",
      fontSize: Math.min(h?.size ?? sizeDefault[level], cap),
    };
  };
  return {
    col, heading,
    bodyFont: s.bodyFamily ? storefrontFonts[s.bodyFamily].stack : bodyDefault,
    bodySize: s.bodySize ?? 16,
  };
}

function inkOn(hex: string) { return storefrontHexColor.test(hex) && luminance(hex) > 0.45 ? "#1a1a1a" : "#ffffff"; }

function Heading({ level, s, cap, children }: { level: HeadingLevel; s: StorefrontAppearance; cap?: number; children: ReactNode }) {
  return <div role="heading" aria-level={Number(level[1])} style={look(s).heading(level, cap)}>{children}</div>;
}

/** A small storefront drawn from the current settings, so every change shows up as you type. */
function MiniStore({ s, mobile }: { s: StorefrontAppearance; mobile: boolean }) {
  const L = look(s);
  const bg = L.col("background"), surf = L.col("surface"), text = L.col("text"), muted = L.col("muted"), link = L.col("link"), accent = L.col("accent"), on = L.col("onAccent");
  const cap = mobile ? 0.62 : 0.8;
  const hs = (lv: HeadingLevel): CSSProperties => ({ ...L.heading(lv), fontSize: Math.max(12, Math.round(L.heading(lv).fontSize as number * cap)) });
  return (
    <div className={`sa-store ${mobile ? "m" : ""}`} style={{ background: bg, color: text, fontFamily: L.bodyFont, fontSize: Math.round(L.bodySize * 0.85) }}>
      <div className="sa-ann" style={{ background: accent, color: on }}>Free delivery on orders over £50</div>
      <div className="sa-nav" style={{ background: surf }}>
        <b style={{ color: accent, fontFamily: "Georgia, serif", fontSize: 17 }}>UtsavVibe</b>
        {!mobile && <><span>Ganesha</span><span>Rakhi</span><span>Gifts</span></>}
        <span style={{ marginLeft: "auto", color: link }}>Cart (2)</span>
      </div>
      <div className="sa-hero">
        <div role="heading" aria-level={1} style={hs("h1")}>Celebrate every festival</div>
        <p style={{ color: muted, margin: "8px 0 12px" }}>Handmade, eco-friendly pieces for your home. <a style={{ color: link }} onClick={(e) => e.preventDefault()} href="#">Our story</a></p>
        <span className="sa-btn" style={{ background: accent, color: on }}>Shop the collection</span>
      </div>
      <div className="sa-cards">
        {["Eco Ganesha", "Rakhi set"].map((n, i) => (
          <div key={n} className="sa-card" style={{ background: surf }}>
            <div className="sa-img" style={{ background: `linear-gradient(135deg, ${accent}55, ${accent}15)` }}>{i ? "🧵" : "🪔"}</div>
            <div role="heading" aria-level={3} style={hs("h3")}>{n}</div>
            <div style={{ color: muted }}>{i ? "Set of 3" : "Clay, 8 inch"}</div>
            <b>£{i ? "14" : "24"}.00</b>
          </div>
        ))}
      </div>
      <div className="sa-foot" style={{ background: accent, color: on }}>
        <div role="heading" aria-level={4} style={{ ...hs("h4"), color: s.h4?.color ?? s.headingColor ?? on }}>Need help?</div>
        <span>Shipping · Returns · Contact</span>
      </div>
    </div>
  );
}

function Block({ id, n, title, note, changed, canManage, onReset, preview, children }: {
  id: string; n: number; title: string; note: string; changed: boolean; canManage: boolean; onReset: () => void; preview: ReactNode; children: ReactNode;
}) {
  return (
    <section className="card sa-block" id={id}>
      <header>
        <span className="sa-n">{n}</span>
        <div><h3>{title}</h3><p>{note}</p></div>
        {changed && <span className="badge good">Customised</span>}
        {changed && canManage && <button type="button" className="link" onClick={onReset}>Reset block</button>}
      </header>
      <div className="sa-prev" aria-label={`${title} preview`}><span className="sa-prev-tag">Preview</span>{preview}</div>
      <div className="sa-fields">{children}</div>
    </section>
  );
}

function Editor({ initial, canManage, extra }: { initial: StorefrontAppearance; canManage: boolean; extra?: ReactNode }) {
  const [settings, setSettings] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [mobile, setMobile] = useState(false);
  const [open, setOpen] = useState<HeadingLevel | null>(null);
  const pending = useRef(false);
  const { dirty, markSaved, saved } = useDirty(settings);
  const warnings = contrastWarnings(settings);
  const L = look(settings);

  function update<K extends keyof StorefrontAppearance>(key: K, value: StorefrontAppearance[K]) {
    setSettings((current) => {
      const next = { ...current };
      if (value === undefined) delete next[key];
      else next[key] = value;
      return next;
    });
    setError("");
  }
  const clear = (keys: (keyof StorefrontAppearance)[]) => setSettings((cur) => { const n = { ...cur }; keys.forEach((k) => delete n[k]); return n; });

  function updateHeading(level: HeadingLevel, change: HeadingAppearance) {
    const heading = { ...settings[level], ...change };
    update(level, Object.values(heading).some((value) => value !== undefined) ? heading : undefined);
  }

  async function save() {
    if (!canManage || pending.current) return false;
    if (!dirty) return true;
    const issue = validate(settings);
    if (issue) {
      setError(issue);
      return false;
    }

    pending.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await api<StorefrontAppearance>(path, { method: "PUT", json: settings, toast: "Storefront appearance saved" });
      setSettings(result);
      markSaved(result);
      return true;
    } catch (error) {
      setError((error as Error).message);
      return false;
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  const { guard } = useUnsavedGuard(canManage && dirty, save);
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const colorsOn = colorKeys.some((k) => settings[k]);
  const textOn = !!(settings.bodyFamily || settings.bodySize);
  const headOn = !!(settings.headingColor || settings.headingFamily);
  const levelsOn = headingLevels.some((l) => settings[l]);

  return (
    <form className="sa" onSubmit={(event) => { event.preventDefault(); void save(); }} noValidate>
      {guard}
      <div className="sa-hero-card">
        <div>
          <h3>Make the storefront yours</h3>
          <p>Colors, text and headings for every market. Each block has its own preview, and the shop on the right updates as you type. Blank means theme default.</p>
        </div>
        <nav className="sa-pills" aria-label="Jump to a block">
          {[["sa-colors", "Colors"], ["sa-text", "Body text"], ["sa-heads", "Headings"], ["sa-levels", "H1–H6"], ["sa-inputs", "Inputs"]].map(([id, label]) => <button key={id} type="button" onClick={() => jump(id)}>{label}</button>)}
        </nav>
      </div>

      <div className="sa-grid">
        <div className="sa-main">
          <fieldset disabled={!canManage || saving} className="store-appearance-fields sa-fieldset">
            <Block id="sa-colors" n={1} title="Colors" note="Backgrounds, text, links and your brand accent." changed={colorsOn} canManage={canManage} onReset={() => clear(colorKeys)}
              preview={
                <>
                  <div className="sa-palette">
                    {colorKeys.map((k) => { const v = L.col(k); return (
                      <div key={k} className="sa-chip" style={{ background: v, color: inkOn(v) }}><b>{storefrontColors[k].label}</b><code>{v.toUpperCase()}</code></div>
                    ); })}
                  </div>
                  <div className="sa-sample" style={{ background: L.col("background"), color: L.col("text"), fontFamily: L.bodyFont }}>
                    <div className="sa-sample-card" style={{ background: L.col("surface") }}>
                      <b>Eco Ganesha</b>
                      <span style={{ color: L.col("muted") }}>Clay, 8 inch · <a href="#" onClick={(e) => e.preventDefault()} style={{ color: L.col("link") }}>Read more</a></span>
                    </div>
                    <span className="sa-btn" style={{ background: L.col("accent"), color: L.col("onAccent") }}>Add to cart</span>
                  </div>
                </>
              }>
              <div className="pf-grid2">
                {colorKeys.map((key) => <ColorField key={key} {...storefrontColors[key]} value={settings[key]} onChange={(color) => update(key, color)} />)}
              </div>
              {warnings.length > 0 && <div className="store-appearance-contrast" role="status">
                <strong>Low contrast</strong>
                <p>These combinations are below 4.5:1 and may be hard to read.</p>
                <ul>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
              </div>}
            </Block>

            <Block id="sa-text" n={2} title="Body text" note="The font and size of normal paragraphs." changed={textOn} canManage={canManage} onReset={() => clear(["bodyFamily", "bodySize"])}
              preview={
                <div className="sa-sample" style={{ background: L.col("background"), color: L.col("text"), fontFamily: L.bodyFont, fontSize: L.bodySize }}>
                  <p style={{ margin: 0 }}>Every piece is hand-finished by our artisans and packed in plastic-free wrapping. <a href="#" onClick={(e) => e.preventDefault()} style={{ color: L.col("link") }}>See how it is made</a>.</p>
                  <p style={{ margin: "6px 0 0", color: L.col("muted"), fontSize: "0.88em" }}>Secondary text looks like this. Delivery in 3 to 5 working days.</p>
                </div>
              }>
              <div className="pf-grid2">
                <FontField label="Body font family" value={settings.bodyFamily} defaultLabel="Theme default (Mukta)" onChange={(font) => update("bodyFamily", font)} />
                <SizeField label="Body font size (px)" value={settings.bodySize} range={storefrontBodySize} onChange={(size) => update("bodySize", size)} />
              </div>
            </Block>

            <Block id="sa-heads" n={3} title="Heading defaults" note="One color and font for every heading, H1 to H6." changed={headOn} canManage={canManage} onReset={() => clear(["headingColor", "headingFamily"])}
              preview={
                <div className="sa-specimen" style={{ background: L.col("background") }}>
                  {headingLevels.map((lv) => <Heading key={lv} level={lv} s={settings} cap={34}>{lv.toUpperCase()} · Festival gifts</Heading>)}
                </div>
              }>
              <div className="pf-grid2">
                <ColorField label="Heading text color" value={settings.headingColor} fallback={defaultStorefrontHeadingColor} onChange={(color) => update("headingColor", color)} />
                <FontField label="Heading font family" value={settings.headingFamily} defaultLabel="Theme default" onChange={(font) => update("headingFamily", font)} />
              </div>
            </Block>

            <Block id="sa-levels" n={4} title="Individual headings" note="Give any level its own color, font or size. Heading sizes adapt to the screen." changed={levelsOn} canManage={canManage} onReset={() => clear([...headingLevels])}
              preview={<div className="sa-levels-hint">Open a level to edit it. Its preview is the line on the row.</div>}>
              <div className="sa-levels">
                {headingLevels.map((level) => {
                  const label = level.toUpperCase();
                  const inherited = settings.headingColor ?? defaultStorefrontHeadingColor;
                  const on = !!settings[level];
                  const isOpen = open === level;
                  return (
                    <div key={level} className={`sa-level ${isOpen ? "open" : ""}`}>
                      <button type="button" className="sa-level-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : level)}>
                        <span className="sa-tag">{label}</span>
                        <span className="sa-level-spec" style={{ background: L.col("background") }}><Heading level={level} s={settings} cap={30}>Handmade with care</Heading></span>
                        {on && <span className="badge good">Custom</span>}
                        <svg className="iv-go" viewBox="0 0 24 24" aria-hidden><path d="M9 6l6 6-6 6" /></svg>
                      </button>
                      {isOpen && (
                        <div className="sa-level-body">
                          <div className="pf-grid2">
                            <ColorField label={`${label} color`} value={settings[level]?.color} fallback={storefrontHexColor.test(inherited) ? inherited : defaultStorefrontHeadingColor} onChange={(color) => updateHeading(level, { color })} />
                            <FontField label={`${label} font family`} value={settings[level]?.family} defaultLabel="Use heading default" onChange={(family) => updateHeading(level, { family })} />
                            <SizeField label={`${label} font size (px)`} value={settings[level]?.size} range={storefrontHeadingSize} onChange={(size) => updateHeading(level, { size })} />
                          </div>
                          {on && <button type="button" className="link" onClick={() => update(level, undefined)}>Reset {label}</button>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Block>
          </fieldset>

          <div id="sa-inputs" className="sa-inputs">{extra}</div>

          {error && <p className="error" role="alert">{error}</p>}
          {canManage && (
            <div className={`sa-bar ${dirty ? "dirty" : ""}`}>
              <span>{dirty ? "You have unsaved changes" : "All changes saved"}</span>
              <div>
                <button type="button" disabled={saving || !Object.keys(settings).length} onClick={() => { setSettings({}); setError(""); }}>Use theme defaults</button>
                {dirty && <button type="button" disabled={saving} onClick={() => { setSettings(saved<StorefrontAppearance>() ?? initial); setError(""); }}>Discard</button>}
                <button type="submit" className="primary" disabled={!dirty || saving}>{saving ? "Saving..." : "Save appearance"}</button>
              </div>
            </div>
          )}
        </div>

        <aside className="sa-aside" aria-label="Live storefront preview">
          <div className="sa-frame">
            <div className="sa-frame-bar">
              <span className="dots"><i /><i /><i /></span>
              <span className="url">utsavvibe.com/us</span>
              <span className="seg" role="group" aria-label="Preview size">
                <button type="button" className={!mobile ? "on" : ""} onClick={() => setMobile(false)}>Desktop</button>
                <button type="button" className={mobile ? "on" : ""} onClick={() => setMobile(true)}>Mobile</button>
              </span>
            </div>
            <div className="sa-frame-body"><MiniStore s={settings} mobile={mobile} /></div>
          </div>
          <p className="muted sa-aside-note">A simplified preview. Real pages also use your images and layout.</p>
        </aside>
      </div>
    </form>
  );
}

export function StorefrontAppearanceSettings({ extra }: { extra?: ReactNode }) {
  const { can } = useCan();
  const { data, error, reload } = useApi<StorefrontAppearance>(path);
  if (data) return <Editor initial={data} canManage={can("settings.manage")} extra={extra} />;
  return (
    <>
      <section className="card">
        <h3>Storefront colors and typography</h3>
        {error ? <p role="alert">{error} <button type="button" onClick={reload}>Try again</button></p>
          : <p role="status">Loading storefront appearance...</p>}
      </section>
      {extra}
    </>
  );
}
