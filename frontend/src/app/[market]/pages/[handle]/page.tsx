import type { Metadata } from "next";
import { AboutPage } from "@/components/store/AboutPage";
import { ContactPage, contactPhoto } from "@/components/store/ContactPage";
import { JsonLd } from "@/components/store/JsonLd";
import { GaneshaPage } from "@/components/store/GaneshaPage";
import { RakhiPage } from "@/components/store/RakhiPage";
import { StoreContent } from "@/components/store/StoreContent";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFaq, getHomeTestimonials, getMarkets, getPage, getPolicyLinks, getFestivalPage, getSite, type CmsPage } from "@/lib/store";
import { primaryFestivalSection, festivalHeading, isFestivalPageHandle, type PublicFestivalSection } from "@/lib/festivalPages";
import { absUrl, siteOrigin } from "@/lib/seo";
import { htmlToText } from "@/lib/text";

type Props = { params: Promise<{ market: string; handle: string }> };

function pageCanonical(origin: string, market: string, handle: string) {
  return absUrl(origin, `/${market.toLowerCase()}/pages/${handle}`);
}

function festivalSeo(page: CmsPage, sections: PublicFestivalSection[], storeName: string) {
  const primary = primaryFestivalSection(sections);
  const intro = primary && "html" in primary ? htmlToText(primary.html) : "";
  const otherCopy = sections.flatMap((section) => "html" in section ? [htmlToText(section.html)] : []).find(Boolean);
  const visibleCopy = intro || otherCopy;
  const heading = primary ? festivalHeading(primary) : page.title;
  const title = page.seoTitle.trim() || `${heading} | ${storeName}`;
  const description = page.seoDescription.trim() || (visibleCopy && (
    visibleCopy.length <= 160 ? visibleCopy : visibleCopy.slice(0, 159).replace(/\s+\S*$/, "") + "…"
  ));
  const image = sections.flatMap((section) => section.kind === "hero" ? [section.image, section.mobileImage] : []).find(({ src }) => src);
  return { title, description, image };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { market, handle } = await params;
  const pageRequest = isFestivalPageHandle(handle) ? getFestivalPage(handle) : null;
  const [page, site, markets, festival] = await Promise.all([getPage(handle), getSite(), getMarkets(), pageRequest]);
  if (!page) return {};
  const seo = festival && festivalSeo(page, festival.sections, site.storeName);
  const title = seo ? seo.title : page.seoTitle || `${page.title} | ${site.storeName}`;
  const description = seo ? seo.description : page.seoDescription || (handle === "about"
    ? "Meet Pearl Mistry and learn how Utsav Vibe brings authentic Ganesh murtis, designer rakhis, and Indian festival decorations to families in Canada and the USA."
    : handle === "contact"
      ? "Contact Utsav Vibe for help with Ganesh murti and rakhi orders. Find our Etobicoke, Edison, and Calgary store locations."
      : htmlToText(page.content).slice(0, 160));
  const origin = siteOrigin(site.publicUrl);
  // The same content is available in every market.
  const canonical = pageCanonical(origin, markets[0]?.code ?? market, handle);
  const festivalPhoto = seo?.image;
  const photo = handle === "contact" ? contactPhoto : festivalPhoto;
  const images = photo?.src ? [{ url: absUrl(origin, photo.src), width: photo.width, height: photo.height, alt: photo.alt }] : undefined;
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
  if (isFestivalPageHandle(handle)) {
    const [festival, testimonials, faq, site, markets] = await Promise.all([
      getFestivalPage(handle),
      handle === "about" ? null : getHomeTestimonials(),
      handle === "about" ? null : getFaq(handle === "rakhi" ? "[faq:cmx8yzpk1000rtet8h27srtni]" : "[faq:cmx8wgxqy000ptedkdgr7nml9]"),
      getSite(),
      getMarkets(),
    ]);
    if (!festival) return content;
    const origin = siteOrigin(site.publicUrl);
    const seo = festivalSeo(page, festival.sections, site.storeName);
    const FestivalPage = handle === "rakhi" ? RakhiPage : GaneshaPage;
    return <>
      <JsonLd data={{
        "@context": "https://schema.org",
        "@type": handle === "about" ? "AboutPage" : "WebPage",
        url: pageCanonical(origin, markets[0]?.code ?? market, handle),
        name: seo.title,
        description: seo.description || undefined,
        primaryImageOfPage: seo.image?.src ? {
          "@type": "ImageObject", url: absUrl(origin, seo.image.src), caption: seo.image.alt || undefined,
        } : undefined,
      }} />
      {handle === "about"
        ? <AboutPage sections={festival.sections} market={market} title={page.title} />
        : <FestivalPage sections={festival.sections} market={market} title={page.title} faq={faq} testimonials={testimonials} />}
    </>;
  }
  return content;
}
