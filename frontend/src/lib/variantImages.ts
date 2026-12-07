import type { StoreProduct, StoreVariant } from "./store";

export function variantForProductImage(product: StoreProduct, url: string) {
  const assigned = product.variants.filter((variant) => variant.imageUrl === url);
  if (assigned.length) return assigned.length === 1 ? assigned[0] : undefined;

  const index = product.images.findIndex((image) => image.url === url);
  if (index < 0) return undefined;
  const alt = product.images[index].alt?.toLowerCase();
  const named = product.variants.filter((variant) => {
    const title = variant.title.trim().toLowerCase();
    return title && title !== "default" && title !== "default title" && alt?.includes(title);
  });
  if (named.length === 1) return named[0];

  if (product.variants.length > 1 && product.images.length === product.variants.length &&
    !product.variants.some((variant) => variant.imageUrl)) return product.variants[index];
}

export function productVariantImage(product: StoreProduct, variant: StoreVariant) {
  if (variant.imageUrl) {
    return product.images.find((image) => image.url === variant.imageUrl) ??
      { url: variant.imageUrl, thumbUrl: variant.imageUrl, alt: "" };
  }
  return product.images.find((image) => variantForProductImage(product, image.url)?.id === variant.id);
}
