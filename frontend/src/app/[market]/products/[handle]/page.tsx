import type { Metadata } from "next";
import { StoreContent } from "@/components/store/StoreContent";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getMarkets, getProduct, getProductDetailSettings, getSite } from "@/lib/store";
import { absUrl, marketAlternates, priceStr, siteOrigin } from "@/lib/seo";
import { htmlToText } from "@/lib/text";
import { productSearchListing } from "@/lib/productSearchListing";
import { JsonLd } from "@/components/store/JsonLd";
import { AddToCart } from "@/components/store/AddToCart";
import { listingImage } from "@/lib/productListings";
import { Gallery } from "@/components/store/Gallery";
import { PdpImageProvider } from "@/components/store/PdpImage";
import { WishButton } from "@/components/store/wishlistContext";
import { ProductShare } from "@/components/store/ProductShare";
import { CompareProducts } from "@/components/store/CompareProducts";
import { ProductBackLink } from "@/components/store/ProductBackLink";
import { Reviews, type ReviewData } from "@/components/store/Reviews";
import { RecentlyViewedProducts } from "@/components/store/RecentlyViewedProducts";

type Props = { params: Promise<{ market: string; handle: string }>; searchParams?: Promise<{ variant?: string | string[]; scanned?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { market, handle } = await params;
  const [p, markets, site] = await Promise.all([getProduct(market.toUpperCase(), handle), getMarkets(), getSite()]);
  if (!p) return {};
  // hreflang only between markets that actually sell this product
  const sold = (await Promise.all(markets.map(async (m) => ((await getProduct(m.code, handle)) ? m : null)))).filter((m) => !!m);
  const origin = siteOrigin(site.publicUrl);
  const { title, description } = productSearchListing({ ...p, description: p.descriptionHtml || p.description });
  return {
    title,
    description,
    alternates: marketAlternates(origin, market, sold, `/products/${handle}`),
    openGraph: { type: "website", title, description, siteName: site.storeName, url: `${origin}/${market.toLowerCase()}/products/${handle}`, images: p.images.slice(0, 4).map((i) => ({ url: i.url, alt: i.alt || p.title })) },
    twitter: { card: "summary_large_image", title, description, images: p.images[0] ? [p.images[0].url] : undefined },
  };
}

export default async function ProductPage({ params, searchParams }: Props) {
  const { market, handle } = await params;
  const { variant, scanned } = (await searchParams) ?? {};
  const [p, markets, site, detailSettings] = await Promise.all([
    getProduct(market.toUpperCase(), handle), getMarkets(), getSite(), getProductDetailSettings(),
  ]);
  const current = markets.find((m) => m.code.toLowerCase() === market.toLowerCase());
  if (!p || !current) notFound();
  const linkedVariant = p.variants.find((v) => v.id === variant);
  const selectedVariant = linkedVariant ?? p.variants.find((v) => v.inStock && v.price != null) ?? p.variants[0];
  const image = listingImage({ product: p, variant: selectedVariant ?? null });
  const origin = siteOrigin(site.publicUrl);
  const pageUrl = `${origin}/${market.toLowerCase()}/products/${handle}`;
  const offers = p.variants.filter((v) => v.price != null).map((v) => ({
    "@type": "Offer",
    url: p.variants.length > 1 ? `${pageUrl}?variant=${v.id}` : pageUrl,
    price: priceStr(v.price!),
    priceCurrency: p.currency,
    availability: `https://schema.org/${v.inStock ? "InStock" : "OutOfStock"}`,
    itemCondition: "https://schema.org/NewCondition",
    ...(p.variants.length > 1 ? { name: v.title } : {}),
    ...(v.sku ? { sku: v.sku } : {}),
    ...(v.barcode ? { gtin: v.barcode } : {}),
  }));
  const first = p.variants[0];
  // approved reviews (fresh: a moderator can hide one at any time)
  const rv = await fetch(`${process.env.BACKEND_URL ?? "http://localhost:4000"}/api/store/reviews/${encodeURIComponent(handle)}`, { cache: "no-store" })
    .then((response) => response.ok ? response.json() as Promise<ReviewData> : null)
    .catch(() => null);

  return (
    <>
      <JsonLd data={[
        {
          "@context": "https://schema.org",
          "@type": "Product",
          name: p.title,
          description: htmlToText(p.descriptionHtml || p.description).slice(0, 5000) || p.title,
          url: pageUrl,
          ...(p.images.length ? { image: p.images.map((i) => absUrl(origin, i.url)) } : {}),
          brand: { "@type": "Brand", name: site.storeName },
          ...(first?.sku ? { sku: first.sku } : {}),
          ...(first?.barcode ? { gtin: first.barcode } : {}),
          offers,
          ...(rv?.count && rv.average ? { aggregateRating: { "@type": "AggregateRating", ratingValue: rv.average, reviewCount: rv.count } } : {}),
        },
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Shop", item: `${origin}/${market.toLowerCase()}` },
            { "@type": "ListItem", position: 2, name: p.title, item: pageUrl },
          ],
        },
      ]} />
      <div className="pdx-navline">
        <ProductBackLink market={market} />
        <p className="crumbs"><Link href={`/${market}`}>Shop</Link> / {p.title}</p>
      </div>
      <PdpImageProvider key={`${p.id}:${selectedVariant?.id ?? ""}`} initial={image?.url}>
      <div className="pdp pdx">
        <Gallery images={p.images} title={p.title} soldOut={p.variants.length > 0 && p.variants.every((v) => !v.inStock)} />
        <div className="pdx-info">
          {p.tags.filter((t) => t !== "demo").length > 0 && <div className="pdx-tags">{p.tags.filter((t) => t !== "demo").slice(0, 4).map((t) => <span key={t}>{t}</span>)}</div>}
          <h1>{p.title}</h1>
          <div className="pdx-product-actions">
            <WishButton id={p.id} title={p.title} className="pdp-wish" />
            <ProductShare title={p.title} variantIds={p.variants.map((option) => option.id)} initialVariantId={selectedVariant?.id} />
          </div>
          {rv?.count ? <a href="#reviews" className="ratingline" aria-label={`${rv.average} out of 5 stars, ${rv.count} reviews`}><span className="stars" aria-hidden="true">{"★★★★★".slice(0, Math.round(rv.average ?? 0))}<i>{"★★★★★".slice(Math.round(rv.average ?? 0))}</i></span> {rv.average} ({rv.count})</a> : null}
          <AddToCart product={p} market={market.toLowerCase()} initialVariantId={selectedVariant?.id} scanned={scanned === "1" && !!linkedVariant} />
          <CompareProducts product={p} market={market.toLowerCase()} initialVariantId={selectedVariant?.id} />
          <ul className="pdx-trust">
            <li><svg viewBox="0 0 24 24" aria-hidden><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM17 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" /></svg><b>{current.shippingRates[0]?.freeOverAmount != null ? "Free delivery" : "Fast delivery"}</b><span>{current.shippingRates[0]?.freeOverAmount != null ? "on qualifying orders" : current.shippingRates[0]?.name ?? "to your door"}</span></li>
            <li><svg viewBox="0 0 24 24" aria-hidden><path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6zM9 12l2 2 4-4" /></svg><b>Secure payment</b><span>Cards via Stripe</span></li>
            <li><svg viewBox="0 0 24 24" aria-hidden><path d="M20 12a8 8 0 11-3-6.2M20 4v5h-5" /></svg><b>{current.taxInclusive ? "Tax included" : "Tax at checkout"}</b><span>No surprises</span></li>
          </ul>
          {p.descriptionHtml && <details className="pdx-acc" open><summary>Description</summary>{/* sanitized by the API when the product is saved */}<StoreContent html={p.descriptionHtml} testimonialEmbeds={p.testimonialEmbeds} /></details>}
          <details className="pdx-acc"><summary>Delivery and tax</summary>
            <ul className="notes">
              <li>{current.taxInclusive ? "Price includes tax" : "Tax calculated at checkout"}</li>
              {current.shippingRates[0] && <li>Delivery: {current.shippingRates[0].name}{current.shippingRates[0].freeOverAmount != null ? " (free over threshold)" : ""}</li>}
              {p.regions.length > 0 && <li>Available in: {p.regions.map((c) => current.regions.find((r) => r.code === c)?.name ?? c).join(", ")}</li>}
              <li>Secure payment with Stripe</li>
            </ul>
          </details>
        </div>
      </div>
      </PdpImageProvider>
      <Reviews handle={handle} data={rv} />
      {detailSettings?.showRecentlyViewed && (
        <RecentlyViewedProducts key={current.code + ":" + p.id} market={current.code.toLowerCase()} productId={p.id} settings={detailSettings.recentlyViewed} />
      )}
    </>
  );
}
