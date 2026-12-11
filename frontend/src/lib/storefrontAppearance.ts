import type { CSSProperties } from "react";
import { headingLevels, storefrontFonts, type StorefrontAppearance } from "../../../shared/storefrontAppearance";

export * from "../../../shared/storefrontAppearance";

const colorVariables = {
  background: "--store-background",
  surface: "--store-surface",
  text: "--store-text",
  muted: "--store-muted",
  link: "--store-link",
  accent: "--store-accent",
  onAccent: "--store-on-accent",
} as const;

export function storefrontAppearanceProps(appearance: StorefrontAppearance) {
  const style: Record<string, string> = {};
  const overrides: string[] = [];

  for (const color of Object.keys(colorVariables) as (keyof typeof colorVariables)[]) {
    const value = appearance[color];
    if (value) style[colorVariables[color]] = value;
  }
  if (appearance.accent) style["--store-accent-hover"] = "color-mix(in srgb, var(--store-accent), black 14%)";
  if (appearance.link) overrides.push("link");
  if (appearance.text) overrides.push("body-color");
  if (appearance.bodyFamily) {
    style["--store-body-font"] = storefrontFonts[appearance.bodyFamily].stack;
    overrides.push("body-font");
  }
  if (appearance.bodySize) {
    style["--store-body-size"] = `${appearance.bodySize / 16}rem`;
    overrides.push("body-size");
  }
  if (appearance.headingColor) {
    style["--store-heading-color"] = appearance.headingColor;
    overrides.push("heading-color");
  }
  if (appearance.headingFamily) {
    style["--store-heading-font"] = storefrontFonts[appearance.headingFamily].stack;
    overrides.push("heading-font");
  }

  for (const level of headingLevels) {
    const heading = appearance[level];
    if (heading?.color) {
      style[`--store-${level}-color`] = heading.color;
      overrides.push(`${level}-color`);
    }
    if (heading?.family) {
      style[`--store-${level}-font`] = storefrontFonts[heading.family].stack;
      overrides.push(`${level}-font`);
    }
    if (heading?.size) {
      const rem = heading.size / 16;
      const min = (rem * 0.8).toFixed(4);
      const base = (rem * 0.7).toFixed(4);
      const fluid = (heading.size * 0.025).toFixed(3);
      style[`--store-${level}-size`] = `clamp(${min}rem, calc(${base}rem + ${fluid}vw), ${rem}rem)`;
      overrides.push(`${level}-size`);
    }
  }

  return {
    style: Object.keys(style).length ? style as CSSProperties : undefined,
    "data-appearance": overrides.length ? overrides.join(" ") : undefined,
  };
}
