import { prisma, parseJson } from "./db.js";
import type { StorefrontAppearance } from "../../shared/storefrontAppearance.js";

// Typed JSON settings stored in the Setting table.
export type CheckoutSettings = { automaticTax: boolean; highValueMinor: number };
export type MarketingSettings = { abandonedEnabled: boolean; delayHours: number };
export const productListingLoadingModes = ["button", "scroll", "both"] as const;
export type ProductListingSettings = {
  columns: number;
  initialCards: number;
  loadingMode: typeof productListingLoadingModes[number];
};
export const defaultProductListingSettings: ProductListingSettings = { columns: 4, initialCards: 8, loadingMode: "button" };
export type ProductDetailSettings = {
  showRecentlyViewed: boolean;
  recentlyViewed: Pick<ProductListingSettings, "columns" | "initialCards">;
};
export const defaultProductDetailSettings: ProductDetailSettings = { showRecentlyViewed: true, recentlyViewed: { columns: 4, initialCards: 4 } };
const DEFAULTS: { prebook: { rules: import("./prebook.js").Rule[] }; checkout: CheckoutSettings; marketing: MarketingSettings; productListing: ProductListingSettings; productDetail: ProductDetailSettings; storefrontAppearance: StorefrontAppearance } = {
  prebook: { rules: [] },
  storefrontAppearance: {},
  productDetail: defaultProductDetailSettings,
  checkout: { automaticTax: false, highValueMinor: 30000 },
  marketing: { abandonedEnabled: false, delayHours: 1 },
  productListing: defaultProductListingSettings,
};
type Key = keyof typeof DEFAULTS;

export async function getSetting<K extends Key>(key: K): Promise<(typeof DEFAULTS)[K]> {
  const row = await prisma.setting.findUnique({ where: { key } });
  return { ...DEFAULTS[key], ...parseJson<Record<string, unknown>>(row?.value ?? "{}", {}) } as (typeof DEFAULTS)[K];
}

export async function putSetting<K extends Key>(key: K, value: (typeof DEFAULTS)[K]) {
  await prisma.setting.upsert({ where: { key }, create: { key, value: JSON.stringify(value) }, update: { value: JSON.stringify(value) } });
}
