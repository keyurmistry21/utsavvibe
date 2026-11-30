import type { Metadata } from "next";
import Link from "next/link";
import { getGallery, getMarkets, getSite } from "@/lib/store";
import { siteOrigin } from "@/lib/seo";
import { CelebrationWall } from "@/components/store/CelebrationWall";

export async function generateMetadata({ params }: { params: Promise<{ market: string }> }): Promise<Metadata> {
  const { market } = await params;
  const site = await getSite();
  const title = `Customer Celebrations | ${site.storeName}`;
  const description = `Real families celebrating Ganesh Chaturthi with their ${site.storeName} idols.`;
  return { title, description, alternates: { canonical: `${siteOrigin(site.publicUrl)}/${(await getMarkets())[0]?.code.toLowerCase() ?? market}/celebrations` }, openGraph: { title, description, images: (await getGallery()).slice(0, 4).map((p) => ({ url: p.image })) } };
}

export default async function Celebrations({ params }: { params: Promise<{ market: string }> }) {
  const { market } = await params;
  const photos = await getGallery();
  return (
    <section className="cw-page">
      <p className="crumbs"><Link href={`/${market}`}>Shop</Link> / Celebrations</p>
      <header className="cw-head">
        <span className="cw-eyebrow">Our community</span>
        <h1>Celebrations at <span className="acc">your home</span></h1>
        <p>Real families, real festivities. A few of our favourite moments of customers welcoming their UtsavVibe idols.</p>
      </header>
      {photos.length ? <CelebrationWall photos={photos} market={market} /> : <p className="muted" style={{ textAlign: "center" }}>Photos are coming soon.</p>}
      <div className="cw-cta"><h2>Make your celebration beautiful</h2><Link className="tbtn" href={`/${market}#shop`}>Shop idols</Link></div>
    </section>
  );
}
