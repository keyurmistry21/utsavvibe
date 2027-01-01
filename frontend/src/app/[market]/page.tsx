import type { Metadata } from "next";
import { getMarkets, getSite } from "@/lib/store";
import { marketAlternates, siteOrigin } from "@/lib/seo";
import MarketHome from "./MarketHome";

export async function generateMetadata({ params }: { params: Promise<{ market: string }> }): Promise<Metadata> {
  const { market } = await params;
  const [site, markets] = await Promise.all([getSite(), getMarkets()]);
  const title = site.metaTitle || `${site.storeName} — Festive & devotional gifts (${market.toUpperCase()})`;
  const description = site.metaDescription || site.tagline;
  const origin = siteOrigin(site.publicUrl);
  return {
    title,
    description,
    alternates: marketAlternates(origin, market, markets, ""),
    openGraph: { title, description, siteName: site.storeName, url: `${origin}/${market.toLowerCase()}`, type: "website" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default function Home({ params }: { params: Promise<{ market: string }> }) { return <MarketHome params={params} />; }
