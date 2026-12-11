import type { StoreProduct, StoreVariant } from "./store";
import { productVariantImage } from "./variantImages";

export type ProductListing = { product: StoreProduct; variant: StoreVariant | null };

export function productListings(products: StoreProduct[]): ProductListing[] {
  return products.flatMap<ProductListing>((product) =>
    product.variants.length
      ? product.variants.map((variant) => ({ product, variant }))
      : [{ product, variant: null }],
  );
}

export function listingStorePrice(variant?: StoreVariant | null, locationId?: string) {
  const prices = variant?.inStorePrices;
  return prices?.find((price) => price.locationId === locationId)
    ?? prices?.find((price) => price.usesMarketPrice)
    ?? prices?.[0];
}

export function listingPrice(variant?: StoreVariant | null) {
  return listingStorePrice(variant)?.amount ?? variant?.price ?? null;
}

export function listingCompareAt(
  variant?: StoreVariant | null,
  price = listingPrice(variant),
  location = listingStorePrice(variant),
) {
  const compareAt = location?.compareAt !== undefined
    ? location.compareAt
    : variant?.compareAt;
  return price != null && compareAt != null && compareAt > price ? compareAt : null;
}

export function priceSavingsLabel(price: number | null, compareAt: number | null) {
  if (price == null || compareAt == null || price < 0 || compareAt <= price) return null;
  const tenths = Math.floor((compareAt - price) * 1000 / compareAt);
  return tenths ? `${tenths / 10}% off` : "<0.1% off";
}

export function listingTitle({ product, variant }: ProductListing) {
  const option = variant?.title.trim();
  return option && !/^default( title)?$/i.test(option) ? `${product.title} - ${option}` : product.title;
}

export function listingHref(market: string, product: StoreProduct, variant?: StoreVariant | null) {
  const base = `/${market.toLowerCase()}/products/${product.handle}`;
  return variant ? `${base}?variant=${encodeURIComponent(variant.id)}` : base;
}

export function listingImage({ product, variant }: ProductListing) {
  return (variant && productVariantImage(product, variant)) ?? product.images[0];
}
