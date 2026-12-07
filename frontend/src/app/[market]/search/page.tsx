import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getMarkets, getProductListingSettings, getProducts } from "@/lib/store";
import { listingTitle, productListings, type ProductListing } from "@/lib/productListings";
import { ProductGrid } from "@/components/store/ProductGrid";

export const metadata: Metadata = { title: "Search", robots: { index: false, follow: true } };

type SP = { q?: string; sort?: string; min?: string; max?: string; stock?: string };
const SORTS: [string, string][] = [["relevance", "Best match"], ["price_asc", "Price: low to high"], ["price_desc", "Price: high to low"], ["title", "Name A to Z"]];

// Every word must match the product or the variant shown on the card.
function score({ product: p, variant }: ProductListing, words: string[]) {
  let total = 0;
  const title = p.title.toLowerCase(), tags = p.tags.join(" ").toLowerCase(), desc = (p.description ?? "").toLowerCase();
  const details = `${variant?.sku ?? ""} ${variant?.barcode ?? ""} ${variant?.title ?? ""} ${Object.values(variant?.options ?? {}).join(" ")}`.toLowerCase();
  for (const w of words) {
    const s = (title.includes(w) ? 10 : 0) + (tags.includes(w) ? 4 : 0) + (details.includes(w) ? 4 : 0) + (desc.includes(w) ? 1 : 0);
    if (!s) return 0; // every word has to match something
    total += s;
  }
  return total;
}

export default async function Search({ params, searchParams }: { params: Promise<{ market: string }>; searchParams: Promise<SP> }) {
  const { market } = await params;
  const sp = await searchParams;
  const markets = await getMarkets();
  const m = markets.find((x) => x.code.toLowerCase() === market.toLowerCase());
  if (!m) notFound();
  const [products, listingSettings] = await Promise.all([getProducts(m.code), getProductListingSettings()]);
  const all = products ?? [];
  const q = (sp.q ?? "").trim().slice(0, 80);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const min = sp.min ? Math.round(parseFloat(sp.min) * 100) : null, max = sp.max ? Math.round(parseFloat(sp.max) * 100) : null;
  const sort = SORTS.some(([k]) => k === sp.sort) ? sp.sort! : "relevance";

  const rows = productListings(all)
    .map((listing) => ({ listing, price: listing.variant?.price ?? null, score: words.length ? score(listing, words) : 1 }))
    .filter(({ listing, price, score }) => {
      if (!score || (sp.stock === "1" && !listing.variant?.inStock)) return false;
      if (min != null && !isNaN(min) && (price === null || price < min)) return false;
      return max == null || isNaN(max) || (price !== null && price <= max);
    });
  if (sort === "price_asc") rows.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
  else if (sort === "price_desc") rows.sort((a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity));
  else if (sort === "title") rows.sort((a, b) => listingTitle(a.listing).localeCompare(listingTitle(b.listing)));
  else rows.sort((a, b) => b.score - a.score);
  const results = rows.map(({ listing }) => listing);

  return (
    <article className="sf-page">
      <p className="crumbs"><Link href={`/${market}`}>Shop</Link> / Search</p>
      <h1>{q ? `Results for “${q}”` : "All products"}</h1>
      <form action={`/${market}/search`} method="get" className="sf-searchform" role="search">
        <input name="q" defaultValue={q} placeholder="Search products, e.g. Ganesha, diya, rakhi" aria-label="Search products" />
        <select name="sort" defaultValue={sort} aria-label="Sort by">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input name="min" defaultValue={sp.min ?? ""} inputMode="decimal" placeholder={`Min ${m.currency}`} aria-label="Minimum price" className="sf-narrow" />
        <input name="max" defaultValue={sp.max ?? ""} inputMode="decimal" placeholder={`Max ${m.currency}`} aria-label="Maximum price" className="sf-narrow" />
        <label className="sf-check"><input type="checkbox" name="stock" value="1" defaultChecked={sp.stock === "1"} /> In stock only</label>
        <button type="submit" className="primary">Search</button>
      </form>
      <p className="muted">{results.length} product{results.length === 1 ? "" : "s"}</p>
      {results.length ? <ProductGrid key={JSON.stringify([market, q, sort, sp.min, sp.max, sp.stock])} market={market} listings={results} settings={listingSettings} /> : <p>Nothing matched. Try fewer words, or <Link href={`/${market}/search`}>see everything</Link>.</p>}
    </article>
  );
}
