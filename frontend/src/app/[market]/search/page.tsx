import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getMarkets, getProductListingSettings, getProducts, getSite, searchStore } from "@/lib/store";
import { productListings, type ProductListing } from "@/lib/productListings";
import { ProductGrid } from "@/components/store/ProductGrid";
import { SearchGroups } from "@/components/store/SearchGroups";

type Props = {
  params: Promise<{ market: string }>;
  searchParams: Promise<{ q?: string | string[] }>;
};

const searchQuery = (q: string | string[] | undefined) => typeof q === "string" ? q.trim().slice(0, 80) : "";

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const [{ q }, site] = await Promise.all([searchParams, getSite()]);
  const query = searchQuery(q);
  return {
    title: [query ? "Search results for “" + query + "”" : "Store search", site.storeName].join(" | "),
    description: "Find products, collections, pages, and answers at " + site.storeName + ".",
    robots: { index: false, follow: true },
  };
}

export default async function Search({ params, searchParams }: Props) {
  const [{ market }, { q }, markets] = await Promise.all([params, searchParams, getMarkets()]);
  const m = markets.find((entry) => entry.code.toLowerCase() === market.toLowerCase());
  if (!m) notFound();
  const query = searchQuery(q);
  const shop = "/" + m.code.toLowerCase();
  const searchPath = shop + "/search";
  const [search, catalog, listingSettings] = await Promise.all([
    query ? searchStore(m.code, query) : null,
    query ? null : getProducts(m.code),
    getProductListingSettings(),
  ]);
  const productsById = new Map(search?.products.map((product) => [product.id, product]));
  const listings: ProductListing[] = search ? search.matches.flatMap(({ productId, variantId }) => {
    const product = productsById.get(productId);
    return product ? [{ product, variant: product.variants.find(({ id }) => id === variantId) ?? null }] : [];
  }) : productListings(catalog ?? []);
  const groups = search?.groups ?? [];

  return (
    <article className="sf-search-page" aria-labelledby="search-results-title">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href={shop}>Shop</Link> / <span aria-current="page">Search</span>
      </nav>
      <h1 className="sec" id="search-results-title">{query ? "Results for “" + query + "”" : "All products"}</h1>
      <form action={searchPath} method="get" className="sf-searchform" role="search" aria-label="Search results">
        <input type="search" name="q" defaultValue={query} maxLength={80} placeholder="Search the store" aria-label="Search the store" />
        <button type="submit" className="primary">Search</button>
      </form>
      {listings.length > 0 && (
        <section className="sf-search-result-group">
          {query && <h2>Products</h2>}
          <ProductGrid key={searchPath + "?" + query} market={m.code.toLowerCase()} listings={listings} settings={listingSettings} />
        </section>
      )}
      <SearchGroups groups={groups} />
      {!listings.length && !groups.length && (
        <div className="sf-empty">
          <h2>No results found</h2>
          <p>Try a different search or <Link href={searchPath}>browse all products</Link>.</p>
        </div>
      )}
    </article>
  );
}
