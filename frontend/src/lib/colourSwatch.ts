// Colour dot for a variant's colour name ("Royal blue", "Maroon Print Khes"), worked out on the storefront.
// Longest known shade name in the text wins; null = no match (caller falls back to the variant photo).
// Deterministic on purpose (no CSS.supports): server and browser must render the same dot.
const SHADES: Record<string, string> = {
  "peacock teal": "#0f6b72", "pastel purple": "#b79ad6", "royal blue": "#2549b8", "navy blue": "#1d2b5e", "sky blue": "#7cc4f0",
  "baby pink": "#f6c1cf", "hot pink": "#e5398b", "rani pink": "#d6246e", "mint green": "#9fdcc0", "parrot green": "#4cb648",
  "bottle green": "#0b5e3b", "olive green": "#6b7a2f", "lemon yellow": "#f4e04d", "mustard yellow": "#d9a514", "rose gold": "#c98b7a",
  "off white": "#f4efe4", "light blue": "#9cc9ef", "dark blue": "#1c3477", "dark green": "#1d5a32", "light pink": "#f7c6d4",
  yellow: "#f2c230", purple: "#7d4bb0", burgundy: "#7a1f2b", maroon: "#7b1e2c", red: "#d62b2b", white: "#ffffff", ivory: "#fbf6e9",
  cream: "#f5ecd5", pink: "#ee8fb0", peach: "#f7b99a", orange: "#f28a1d", saffron: "#f4a024", gold: "#d4a73c", golden: "#d4a73c",
  silver: "#c4c7cc", green: "#2f9a4b", teal: "#14857f", blue: "#2f6fd6", navy: "#1d2b5e", black: "#1d1d1d", grey: "#8d8d8d",
  gray: "#8d8d8d", brown: "#7a4b2a", beige: "#e2cfae", magenta: "#c3247f", lavender: "#c3b1e1", turquoise: "#2bb3b1", mint: "#9fdcc0",
  wine: "#6d1a36", rust: "#b5521f", copper: "#b8733d", multicolour: "conic-gradient(#f2c230, #d62b2b, #7d4bb0, #2f6fd6, #2f9a4b, #f2c230)",
  multicolor: "conic-gradient(#f2c230, #d62b2b, #7d4bb0, #2f6fd6, #2f9a4b, #f2c230)",
};
const NAMES = Object.keys(SHADES).sort((a, b) => b.length - a.length);

export function colourSwatch(name: string): string | null {
  const text = ` ${name.toLowerCase().replace(/[^a-z]+/g, " ").trim()} `;
  const hit = NAMES.find((n) => text.includes(` ${n} `));
  return hit ? SHADES[hit] : null;
}

/** The option key that holds a colour ("Color", "Colour", "Shade"), if the product has one. */
export const colourKey = (keys: string[]) => keys.find((key) => /^(colou?r|shade)s?$/i.test(key.trim()));
