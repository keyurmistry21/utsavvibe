"use client";

import { useId, useRef, useState } from "react";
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

function Editor({ initial, canManage }: { initial: StorefrontAppearance; canManage: boolean }) {
  const [settings, setSettings] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const { dirty, markSaved, saved } = useDirty(settings);
  const warnings = contrastWarnings(settings);

  function update<K extends keyof StorefrontAppearance>(key: K, value: StorefrontAppearance[K]) {
    setSettings((current) => {
      const next = { ...current };
      if (value === undefined) delete next[key];
      else next[key] = value;
      return next;
    });
    setError("");
  }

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

  return (
    <section className="card pf-sec store-appearance-card">
      {guard}
      <header>
        <h3>Storefront colors and typography</h3>
        <p>These settings apply to all storefront markets. Leave a field blank to use its default.</p>
      </header>
      <form onSubmit={(event) => { event.preventDefault(); void save(); }} noValidate>
        <fieldset disabled={!canManage || saving} className="store-appearance-fields">
          <h4>Colors</h4>
          <div className="pf-grid2">
            {colorKeys.map((key) => (
              <ColorField key={key} {...storefrontColors[key]} value={settings[key]} onChange={(color) => update(key, color)} />
            ))}
          </div>
          <h4>Body text</h4>
          <div className="pf-grid2">
            <FontField label="Body font family" value={settings.bodyFamily} defaultLabel="Theme default (Mukta)" onChange={(font) => update("bodyFamily", font)} />
            <SizeField label="Body font size (px)" value={settings.bodySize} range={storefrontBodySize} onChange={(size) => update("bodySize", size)} />
          </div>
          <h4>Heading defaults</h4>
          <p className="muted">The heading color applies to H1–H6 unless a level has its own color.</p>
          <div className="pf-grid2">
            <ColorField label="Heading text color" value={settings.headingColor} fallback={defaultStorefrontHeadingColor} onChange={(color) => update("headingColor", color)} />
            <FontField label="Heading font family" value={settings.headingFamily} defaultLabel="Theme default" onChange={(font) => update("headingFamily", font)} />
          </div>
          <h4>Individual headings</h4>
          <p className="muted">Set an optional style for each level. Heading sizes adapt to the screen width.</p>
          <div className="pf-grid2 store-appearance-headings">
            {headingLevels.map((level) => {
              const label = level.toUpperCase();
              const inherited = settings.headingColor ?? defaultStorefrontHeadingColor;
              return (
                <fieldset key={level}>
                  <legend>{label}</legend>
                  <ColorField label={`${label} color`} value={settings[level]?.color} fallback={storefrontHexColor.test(inherited) ? inherited : defaultStorefrontHeadingColor} onChange={(color) => updateHeading(level, { color })} />
                  <FontField label={`${label} font family`} value={settings[level]?.family} defaultLabel="Use heading default" onChange={(family) => updateHeading(level, { family })} />
                  <SizeField label={`${label} font size (px)`} value={settings[level]?.size} range={storefrontHeadingSize} onChange={(size) => updateHeading(level, { size })} />
                </fieldset>
              );
            })}
          </div>
        </fieldset>
        {warnings.length > 0 && <div className="store-appearance-contrast" role="status">
          <strong>Low contrast</strong>
          <p>These combinations are below 4.5:1 and may be hard to read.</p>
          <ul>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </div>}
        {error && <p className="error" role="alert">{error}</p>}
        {canManage && <div className="store-appearance-actions">
          <button type="button" disabled={saving || !Object.keys(settings).length} onClick={() => { setSettings({}); setError(""); }}>Use theme defaults</button>
          {dirty && <button type="button" disabled={saving} onClick={() => { setSettings(saved<StorefrontAppearance>() ?? initial); setError(""); }}>Discard</button>}
          <button type="submit" className="primary" disabled={!dirty || saving}>{saving ? "Saving..." : "Save storefront appearance"}</button>
        </div>}
      </form>
    </section>
  );
}

export function StorefrontAppearanceSettings() {
  const { can } = useCan();
  const { data, error, reload } = useApi<StorefrontAppearance>(path);
  if (data) return <Editor initial={data} canManage={can("settings.manage")} />;
  return (
    <section className="card">
      <h3>Storefront colors and typography</h3>
      {error ? <p role="alert">{error} <button type="button" onClick={reload}>Try again</button></p>
        : <p role="status">Loading storefront appearance...</p>}
    </section>
  );
}
