"use client";

import { Restock } from "./Restock";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { ProductListingSettings } from "@/lib/productListingSettings";
import { listingCompareAt, listingHref, listingImage, listingPrice, listingStorePrice, listingTitle, priceSavingsLabel, type ProductListing } from "@/lib/productListings";
import { money } from "@/lib/api";
import { ProductArt } from "./ProductArt";
import { WishButton } from "./wishlistContext";
import { QuickView } from "./QuickView";
import { SoldBadge } from "./SoldBadge";

function ProductCard({ market, listing, onQuickView }: {
  market: string;
  listing: ProductListing;
  onQuickView: (listing: ProductListing) => void;
}) {
  const { product } = listing;
  const [selectedId, setSelectedId] = useState(listing.variant?.id);
  const variant = product.variants.find((option) => option.id === selectedId) ?? listing.variant;
  const store = listingStorePrice(variant);
  const soldOut = !variant?.inStock || store?.soldOut;
  const selected = { product, variant };
  const title = listingTitle(selected);
  const image = listingImage(selected);
  const price = listingPrice(variant);
  const compareAt = listingCompareAt(variant, price);
  const savings = priceSavingsLabel(price, compareAt);
  const href = listingHref(market, product, variant);

  return (
    <div className="pcard-wrap">
      <Link href={href} className="pcard">
        <div className="pimg">
          {image ? <img src={image.thumbUrl || image.url} alt={image.alt || title} width={600} height={600} loading="lazy" /> : <ProductArt title={title} />}
          {soldOut && <SoldBadge />}
        </div>
        <div className="pinfo">
          <span className="ptitle">{title}</span>
          <span className="pprice">
            {price != null ? money(price, product.currency) : "Unavailable"}
            {compareAt != null && <s className="compare-price" title="Compare-at price">{money(compareAt, product.currency)}</s>}
            {savings && <span className="price-savings">{savings}</span>}
          </span>
        </div>
      </Link>
      <div className="pcard-actions">
        <WishButton id={product.id} title={product.title} />
        <button type="button" className="qv-btn" onClick={() => onQuickView(selected)}
          aria-label={`Quick view ${title}`} aria-haspopup="dialog" title="Quick view">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z" />
            <circle cx="12" cy="12" r="2.5" />
          </svg>
        </button>
      </div>
      {product.variants.length > 1 && (
        <div className="pcard-swatches" role="group" aria-label={`Variants of ${product.title}`}>
          {product.variants.map((option) => {
            const swatch = listingImage({ product, variant: option });
            return (
              <button type="button" key={option.id} className="pcard-swatch" onClick={() => setSelectedId(option.id)}
                aria-pressed={option.id === variant?.id} aria-label={option.title} title={option.title}>
                {swatch ? <img src={swatch.thumbUrl || swatch.url} alt="" width={28} height={28} loading="lazy" /> : option.title}
              </button>
            );
          })}
        </div>
      )}
      {variant && soldOut
        ? <Restock locationId={store?.locationId} product={product} variant={variant} market={market} />
        : <Link href={href} className="variant-details" aria-label={`View details for ${title}`}>View Details</Link>}
    </div>
  );
}

export function ProductGrid({ market, listings, settings }: {
  market: string;
  listings: ProductListing[];
  settings: ProductListingSettings;
}) {
  const [quick, setQuick] = useState<ProductListing | null>(null);
  const closeQuick = useCallback(() => setQuick(null), []);
  const [batches, setBatches] = useState(1);
  const grid = useRef<HTMLDivElement>(null);
  const loadMore = useRef<HTMLDivElement>(null);
  const hasScrolled = useRef(false);
  const focusIndex = useRef<number | null>(null);
  const [observerAvailable, setObserverAvailable] = useState(true);
  const visibleCount = Math.min(listings.length, batches * settings.initialCards);
  const hasMore = visibleCount < listings.length;
  const autoLoad = settings.loadingMode === "scroll" || settings.loadingMode === "both";
  const showButton = settings.loadingMode !== "scroll" || !observerAvailable;
  const gridStyle = { "--product-columns": settings.columns } as CSSProperties;

  // A click and an intersection can request the same batch during one render.
  const showNextBatch = useCallback(() => {
    setBatches((current) => Math.max(current, batches + 1));
  }, [batches]);

  useEffect(() => {
    const target = loadMore.current;
    if (!autoLoad || !hasMore || !target) return;
    if (typeof IntersectionObserver !== "function") {
      setObserverAvailable(false);
      return;
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) showNextBatch();
    }, { rootMargin: "0px 0px 160px" });
    const observe = () => {
      hasScrolled.current = true;
      observer.observe(target);
    };

    if (hasScrolled.current || window.scrollY > 0 || document.documentElement.scrollHeight <= window.innerHeight) {
      observe();
    } else {
      window.addEventListener("scroll", observe, { passive: true, once: true });
    }

    return () => {
      window.removeEventListener("scroll", observe);
      observer.disconnect();
    };
  }, [autoLoad, hasMore, showNextBatch]);

  useEffect(() => {
    if (focusIndex.current === null) return;
    grid.current?.children[focusIndex.current]?.querySelector("a")?.focus();
    focusIndex.current = null;
  }, [visibleCount]);

  return (
    <>
      <div className="pgrid" ref={grid} style={gridStyle}>
        {listings.slice(0, visibleCount).map((listing) => (
          <ProductCard key={listing.variant?.id ?? listing.product.id} market={market} listing={listing} onQuickView={setQuick} />
        ))}
      </div>
      {hasMore && (
        <div className="pgrid-more" ref={loadMore}>
          {showButton && (
            <button type="button" className="primary" onClick={() => {
              focusIndex.current = visibleCount;
              showNextBatch();
            }}>Load More</button>
          )}
        </div>
      )}
      {quick && <QuickView product={quick.product} initialVariantId={quick.variant?.id} market={market} onClose={closeQuick} />}
    </>
  );
}
