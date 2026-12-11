export const storefrontColors = {
  background: { label: "Page background", fallback: "#ffffff" },
  surface: { label: "Header and card surfaces", fallback: "#ffffff" },
  text: { label: "Body text", fallback: "#202020" },
  muted: { label: "Secondary text", fallback: "#666666" },
  link: { label: "Text links", fallback: "#d95f00" },
  accent: { label: "Brand accent", fallback: "#f97203" },
  onAccent: { label: "Text on accent", fallback: "#ffffff" },
} as const;

export const storefrontFonts = {
  system: { label: "System sans-serif", stack: "system-ui, sans-serif" },
  arial: { label: "Arial", stack: "Arial, Helvetica, sans-serif" },
  verdana: { label: "Verdana", stack: "Verdana, Geneva, sans-serif" },
  georgia: { label: "Georgia", stack: "Georgia, serif" },
  palatino: { label: "Palatino", stack: "Palatino, 'Palatino Linotype', Georgia, serif" },
  times: { label: "Times New Roman", stack: "'Times New Roman', Times, serif" },
} as const;

export const defaultStorefrontHeadingColor = "#202020";
export const headingLevels = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;
export const storefrontBodySize = { min: 14, max: 26 } as const;
export const storefrontHeadingSize = { min: 12, max: 96 } as const;
export const storefrontHexColor = /^#[0-9a-f]{6}$/i;

export type StorefrontColor = keyof typeof storefrontColors;
export type StorefrontFont = keyof typeof storefrontFonts;
export type HeadingLevel = typeof headingLevels[number];
export type HeadingAppearance = { color?: string; family?: StorefrontFont; size?: number };

export type StorefrontAppearance = Partial<Record<StorefrontColor, string>> & {
  bodyFamily?: StorefrontFont;
  bodySize?: number;
  headingColor?: string;
  headingFamily?: StorefrontFont;
} & Partial<Record<HeadingLevel, HeadingAppearance>>;
