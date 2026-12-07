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
