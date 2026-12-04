import type { Metadata } from "next";
import { AboutPage, aboutShareImage } from "@/components/store/AboutPage";
import { ContactPage, contactPhoto } from "@/components/store/ContactPage";
import { GaneshaPage, ganeshaPhoto } from "@/components/store/GaneshaPage";
import { RakhiPage, rakhiPhoto } from "@/components/store/RakhiPage";
import { StoreContent } from "@/components/store/StoreContent";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFaq, getHomeTestimonials, getMarkets, getPage, getPolicyLinks, getSite } from "@/lib/store";
import { absUrl, siteOrigin } from "@/lib/seo";
import { htmlToText } from "@/lib/text";

type Props = { params: Promise<{ market: string; handle: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { market, handle } = await params;
  const [page, site, markets] = await Promise.all([getPage(handle), getSite(), getMarkets()]);
  if (!page) return {};
  const title = page.seoTitle || `${page.title} | ${site.storeName}`;
  const description = page.seoDescription || (handle === "about"
    ? "Meet Pearl Mistry and learn how Utsav Vibe brings authentic Ganesh murtis, designer rakhis, and Indian festival decorations to families in Canada and the USA."
    : handle === "contact"
      ? "Contact Utsav Vibe for help with Ganesh murti and rakhi orders. Find our Etobicoke, Edison, and Calgary store locations."
      : htmlToText(page.content).slice(0, 160));
  const origin = siteOrigin(site.publicUrl);
  // The same content is available in every market.
  const canonical = `${origin}/${(markets[0]?.code ?? market).toLowerCase()}/pages/${handle}`;
  const images = handle === "about"
    ? [{ url: absUrl(origin, aboutShareImage), width: 1920, height: 934, alt: "Ganesh murti, floral toran, and rakhis from Utsav Vibe" }]
    : handle === "contact"
      ? [{ url: absUrl(origin, contactPhoto.src), width: contactPhoto.width, height: contactPhoto.height, alt: contactPhoto.alt }]
      : handle === "eco-friendly-ganesha"
        ? [{ url: absUrl(origin, ganeshaPhoto.src), width: ganeshaPhoto.width, height: ganeshaPhoto.height, alt: ganeshaPhoto.alt }]
        : handle === "rakhi"
          ? [{ url: absUrl(origin, rakhiPhoto.src), width: rakhiPhoto.width, height: rakhiPhoto.height, alt: rakhiPhoto.alt }]
          : undefined;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { type: "website", title, description, siteName: site.storeName, url: canonical, images },
    twitter: { card: images ? "summary_large_image" : "summary", title, description, images },
  };
}

export default async function CmsPage({ params }: Props) {
  const { market, handle } = await params;
  const page = await getPage(handle);
  if (!page) notFound();
  if (handle === "contact") {
    const policies = await getPolicyLinks();
    const privacyHref = policies.some(({ key }) => key === "privacy")
      ? `/${market}/policies/privacy`
      : (await getPage("privacy-policy")) ? `/${market}/pages/privacy-policy` : "https://utsavvibe.com/pages/privacy-policy";
    return <ContactPage privacyHref={privacyHref} />;
  }
  const content = (
    <article className="sf-page">
      <p className="crumbs"><Link href={`/${market}`}>Shop</Link> / {page.title}</p>
      <h1>{page.title}</h1>
      {/* sanitized by the API when the page is saved */}
      <StoreContent html={page.content} testimonialEmbeds={page.testimonialEmbeds} />
    </article>
  );
  if (handle === "eco-friendly-ganesha") {
    const [testimonials, faq] = await Promise.all([
      getHomeTestimonials(),
      getFaq("[faq:cmx8wgxqy000ptedkdgr7nml9]"),
    ]);
    return <GaneshaPage page={page} market={market} testimonials={testimonials} faq={faq} fallback={content} />;
  }
  if (handle === "rakhi") {
    const [testimonials, faq] = await Promise.all([
      getHomeTestimonials(),
      getFaq("[faq:cmx8yzpk1000rtet8h27srtni]"),
    ]);
    return <RakhiPage page={page} market={market} testimonials={testimonials} faq={faq} fallback={content} />;
  }
  return handle === "about" ? <AboutPage page={page} market={market} fallback={content} /> : content;
}
