"use client";

import { useEffect, useState } from "react";
import type { ProductListing } from "@/lib/productListings";
import type { ProductDetailSettings, StoreProduct } from "@/lib/store";
import { ProductGrid } from "./ProductGrid";

const historyKey = "recently-viewed-products:v1";
const historyLimit = 12;

function previousProducts(productId: string) {
  let history: unknown;
  try {
    history = JSON.parse(localStorage.getItem(historyKey) ?? "[]");
  } catch {
    history = [];
  }
  const ids = Array.isArray(history)
    ? [...new Set(history.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 100 && id !== productId))].slice(0, historyLimit)
    : [];
  try {
    localStorage.setItem(historyKey, JSON.stringify([productId, ...ids]));
  } catch {
    // Browsing still works when storage is unavailable.
  }
  return ids;
}

export function RecentlyViewedProducts({ market, productId, settings }: {
  market: string;
  productId: string;
  settings: ProductDetailSettings["recentlyViewed"];
}) {
  const [listings, setListings] = useState<ProductListing[]>([]);

  useEffect(() => {
    const ids = previousProducts(productId);
    if (!ids.length) return;
    const request = new AbortController();
    fetch("/api/store/markets/" + encodeURIComponent(market) + "/products/selection", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
      signal: request.signal,
    })
      .then((response) => response.ok ? response.json() as Promise<StoreProduct[]> : [])
      .then((products) => {
        if (request.signal.aborted) return;
        setListings(products.filter((product) => product.id !== productId).map((product) => ({
          product,
          variant: product.variants.find((entry) => entry.inStock && entry.price != null)
            ?? product.variants.find((entry) => entry.price != null)
            ?? product.variants[0]
            ?? null,
        })));
      })
      .catch(() => { /* The product page remains usable if the catalog request fails. */ });
    return () => request.abort();
  }, [market, productId]);

  if (!listings.length) return null;
  return (
    <section className="pdx-recent" aria-labelledby="recently-viewed-heading">
      <h2 className="sec" id="recently-viewed-heading">Recently Viewed Products</h2>
      <ProductGrid market={market} listings={listings.slice(0, settings.initialCards)} settings={{ ...settings, loadingMode: "button" }} />
    </section>
  );
}
