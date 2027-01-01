import type { FestivalPageHandle, PublicFestivalSection } from "./festivalPages";
import type { PackageMeasurements } from "./api";
import { storeSearchPath, type SearchGroup } from "./storeSearch";
import { defaultProductListingSettings, type ProductListingSettings } from "./productListingSettings";
import { defaultProductFilters, type ProductFilterSetting } from "./productFilters";
import type { StorefrontAppearance } from "./storefrontAppearance";

// Server-side data access for the storefront (runs in Next server components).
const BACKEND = process.env.BACKEND_URL ?? "http://localhost:4000";

export type StoreMarket = {
  id: string; code: string; name: string; currency: string; countries: string[];
  taxRateBps: number; taxInclusive: boolean;
  regions: { code: string; name: string; taxRateBps: number }[];
  shippingRates: { id: string; name: string; amount: number; freeOverAmount: number | null }[];
};
export type StoreVariant = {
  packaging?: PackageMeasurements;
  stockLocations?: { id: string; name: string }[];
  inStorePrices?: { soldOut?: boolean; locationId: string; name: string; amount: number; compareAt?: number | null; usesMarketPrice?: boolean }[];
  id: string; title: string; options: Record<string, string>; inStock: boolean; stockLeft?: number | null; price: number | null; compareAt: number | null; sku?: string | null; barcode?: string | null; imageUrl?: string | null;
};
export type StoreProduct = {
  isGiftCard?: boolean;
  id: string; handle: string; title: string; description: string; descriptionHtml: string; testimonialEmbeds?: TestimonialEmbeds; seoTitle: string; seoDescription: string; tags: string[]; currency: string; regions: string[]; images: { url: string; thumbUrl: string; alt: string }[]; variants: StoreVariant[];
};

async function get<T>(path: string, fresh = false): Promise<T | null> {
  const personalized = /^\/(markets\/|collections|blog|pages|gallery)/.test(path);
  const token = personalized ? (await (await import("next/headers")).cookies()).get("uv_cust")?.value : "";
  const res = await fetch(`${BACKEND}/api/store${path}`, personalized ? { cache:"no-store", headers:{cookie:"uv_cust="+encodeURIComponent(token ?? "")} } : fresh ? { cache: "no-store" } : { next: { revalidate: 15 } });
  if (res.status === 403) return (path.endsWith("/products") ? [] : null) as T | null;
  if (!res.ok) throw new Error(`store api ${res.status}`);
  return res.json();
}

// The API response can be an older shape when it comes from Next's data cache, so fill in anything missing.
const escHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const normProduct = (p: StoreProduct): StoreProduct => ({ ...p, descriptionHtml: p.descriptionHtml ?? (p.description ? `<p>${escHtml(p.description)}</p>` : ""), seoTitle: p.seoTitle ?? "", seoDescription: p.seoDescription ?? "", images: p.images ?? [], regions: p.regions ?? [], tags: p.tags ?? [], variants: p.variants ?? [] });
const normMarket = (m: StoreMarket): StoreMarket => ({ ...m, regions: m.regions ?? [], shippingRates: m.shippingRates ?? [], countries: m.countries ?? [] });

export const getMarkets = async () => ((await get<StoreMarket[]>("/markets")) ?? []).map(normMarket);
export const getProducts = async (code: string) => (await get<StoreProduct[]>(`/markets/${code}/products`))?.map(normProduct) ?? null;
export const getProduct = async (code: string, handle: string) => {
  const p = await get<StoreProduct>(`/markets/${code}/products/${handle}`, true);
  return p ? normProduct(p) : null;
};

export type StoreSearch = {
  groups: SearchGroup[];
  products: StoreProduct[];
  matches: { productId: string; variantId: string | null }[];
};
export const searchStore = (code: string, query: string) =>
  get<StoreSearch>(storeSearchPath(code, query), true);

export type MenuItem = { label: string; url: string; children?: { label: string; url: string }[] };
export type SoldBadgeCfg = { style: "tag" | "ribbon" | "stamp" | "circle" | "banner" | "fade" | "corner" | "diagonal" | "topbar" | "ticket" | "crossout" | "flag" | "frame" | "glass" | "sticker" | "starburst" | "dot" | "outline" | "custom"; label: string; imageUrl: string; position: "tl" | "tr" | "bl" | "br" | "c"; size: "small" | "medium" | "large"; color: string; photo: "none" | "fade" | "gray" | "blur" };
export type HomeSlide = { image: string; alt: string; sub: string; title1: string; title2: string; text: string; button: string; href: string };
export type HomeShowcase = { small: string; title1: string; title2: string; text: string; button: string; href: string; reverse: boolean; tint: boolean; images: { image: string; href: string }[] };
export type HomeContent = { slides: HomeSlide[]; showcases: HomeShowcase[] };
export type FooterContent = {
  html: string; instagramUrl: string; whatsappUrl: string;
  addresses: string[]; addressFormat?: "html"; email: string; phone: string;
};
export type Site = { home?: HomeContent; soldBadge?: SoldBadgeCfg; favicon: string; headerLogo: string; footerLogo: string; publicUrl?: string; storeName: string; announcement: string; tagline: string; metaTitle: string; metaDescription: string; headerMenu: MenuItem[]; footerMenu: MenuItem[]; footerContent?: FooterContent; popup?: { enabled: boolean; title: string; text: string } & import("@/lib/opening").PopupSchedule };
const defaultSite: Site = { favicon: "", headerLogo: "", footerLogo: "", storeName: "UtsavVibe", announcement: "", tagline: "Festive & devotional gifts for every celebration.", metaTitle: "", metaDescription: "", headerMenu: [{ label: "Shop", url: "/" }], footerMenu: [] };
// never let a CMS hiccup take the whole storefront down: fall back to the defaults
export const getSite = async (): Promise<Site> => {
  try { return { ...defaultSite, ...((await get<Site>("/site")) ?? {}) }; } catch { return defaultSite; }
};
export type FaqItem = { q: string; a: string; format?: "html" };
export type StoreFaq = { id?: string; items: FaqItem[] };
export const getFaq = (shortcode: `[faq:${string}]`) =>
  get<StoreFaq>(`/faq/${encodeURIComponent(shortcode.slice("[faq:".length, -1))}`, true);
export const getHomeFaq = () => getFaq("[faq:home]");
export type HomeTestimonials = {
  heading: string; accent: string; description: string;
  slidesPerView: number; showArrows: boolean; showDots: boolean;
  items: { author: string; quote: string; format?: "html" }[];
};
export type TestimonialEmbeds = Record<string, HomeTestimonials>;
export const getHomeTestimonials = () => get<HomeTestimonials>("/testimonials/home", true).catch(() => null);
export type CmsPage = { handle: string; title: string; content: string; testimonialEmbeds?: TestimonialEmbeds; seoTitle: string; seoDescription: string };
export const getStorefrontAppearance = async () =>
  (await get<StorefrontAppearance>("/appearance", true).catch(() => null)) ?? {};

export const getProductListingSettings = async () =>
  (await get<ProductListingSettings>("/product-listing", true).catch(() => null)) ?? defaultProductListingSettings;

export type ProductDetailSettings = {
  showRecentlyViewed: boolean;
  recentlyViewed: Pick<ProductListingSettings, "columns" | "initialCards">;
};
export const getProductDetailSettings = () =>
  get<ProductDetailSettings>("/product-detail", true).catch(() => null);

export const getProductFilters = async () =>
  (await get<ProductFilterSetting[]>("/product-filters", true).catch(() => null)) ?? defaultProductFilters;

export const getFestivalPage = (handle: FestivalPageHandle) => get<{ sections: PublicFestivalSection[]; faqId: string | null }>(`/${handle}-page`, true);
export const getPage = (handle: string) => get<CmsPage>(`/pages/${encodeURIComponent(handle)}`, true) // not cached: Next keeps a stale 200 forever when the page later becomes a 404 (hidden/deleted);
/** "/pages/about" is relative to the market being browsed; full links are left alone. */
export const menuHref = (code: string, url: string) => (url.startsWith("/") ? `/${code}${url === "/" ? "" : url}` : url);

export type PolicyLink = { key: string; title: string };
export const getPolicyLinks = async (): Promise<PolicyLink[]> => { try { return (await get<PolicyLink[]>("/policies", true)) ?? []; } catch { return []; } };
export const getPolicy = (key: string) => get<{ key: string; title: string; content: string; testimonialEmbeds?: TestimonialEmbeds }>(`/policies/${encodeURIComponent(key)}`, true);

export type CollectionLink = { handle: string; title: string };
export const getCollections = async (): Promise<CollectionLink[]> => { try { return (await get<CollectionLink[]>("/collections", true)) ?? []; } catch { return []; } };
export type Collection = { handle: string; title: string; descriptionHtml: string; testimonialEmbeds?: TestimonialEmbeds; seoTitle: string; seoDescription: string; products: StoreProduct[] };
export const getCollection = async (code: string, handle: string) => {
  const c = await get<Collection>(`/markets/${code}/collections/${encodeURIComponent(handle)}`, true);
  return c ? { ...c, products: c.products.map(normProduct) } : null;
};

export type BlogSummary = { handle: string; title: string; excerpt: string; author: string; coverImage: string; publishedAt: string; tags: string[] };
export type BlogPost = BlogSummary & { contentHtml: string; testimonialEmbeds?: TestimonialEmbeds; seoTitle: string; seoDescription: string };
export const getPosts = async (): Promise<BlogSummary[]> => { try { return (await get<BlogSummary[]>("/blog", true)) ?? []; } catch { return []; } };
export const getPost = (handle: string) => get<BlogPost>(`/blog/${encodeURIComponent(handle)}`, true);

export type CelebrationPhoto = { id: string; image: string; thumb: string; image2?: string; thumb2?: string; width: number; height: number; caption: string; name: string; place: string; year: number | null; productHandle: string };
// fresh on purpose: unpublishing or deleting a photo must take it off the site straight away
export const getGallery = async (): Promise<CelebrationPhoto[]> => { try { return (await get<CelebrationPhoto[]>("/gallery", true)) ?? []; } catch { return []; } };
