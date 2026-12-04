import { DomUtils, parseDocument } from "htmlparser2";
import Link from "next/link";
import type { ReactNode } from "react";
import { splitCmsSections } from "@/lib/cmsSections";
import type { CmsPage, HomeTestimonials, StoreFaq } from "@/lib/store";
import { Faq } from "./HomeSections";
import { StoreAssurances } from "./StoreAssurances";
import { StoreContent } from "./StoreContent";
import { Testimonials } from "./Testimonials";

const art = "/theme/rakhi/";
export const rakhiPhoto = {
  src: art + "hero.webp", width: 1920, height: 934,
  alt: "Designer rakhis displayed on peach stands for Raksha Bandhan",
};
const faqPhoto = {
  src: art + "faq.webp",
  alt: "Bhaiya-Bhabhi rakhi sets on white fabric",
  width: 750,
  height: 663,
};
const collections = [
  { label: "All Rakhi", image: "all-rakhi", tag: "", width: 720, height: 720, alt: "Red and gold handcrafted rakhis" },
  { label: "Couple Rakhi", image: "couple-rakhi", tag: "couple rakhi", width: 720, height: 720, alt: "Coordinating Bhaiya-Bhabhi rakhi sets" },
  { label: "Brother Rakhi", image: "brother-rakhi", tag: "brother rakhi", width: 720, height: 720, alt: "Rakhis with red, green and gold threads" },
  { label: "Kids Rakhi", image: "kids-rakhi", tag: "kids rakhi", width: 444, height: 445, alt: "Kids' rakhis featuring Krishna and Ganesha" },
];
const features = [
  { title: "Authentic Indian Designs", image: art + "threads.webp" },
  { title: "Premium Quality Materials", image: art + "premium.webp" },
  { title: "Hand Made", image: "/theme/hand-mad.webp" },
  { title: "Traditional Festival Experience", image: art + "festival.webp" },
];
const legacyIntro = "Handcrafted designer rakhis for Ontario, Toronto and beyond. Browse all rakhis, couple rakhis (Bhai and Bhabhi) and brother rakhis.";
const legacyFeatures = "Divine craftsmanship meets environmental consciousness: authentic Indian designs, premium quality materials, hand made, and a traditional festival experience.";
const plainText = (html: string) => DomUtils.textContent(parseDocument(html)).replace(/\s+/g, " ").trim();

export function RakhiPage({ page, market, testimonials, faq, fallback }: {
  page: CmsPage;
  market: string;
  testimonials: HomeTestimonials | null;
  faq: StoreFaq | null;
  fallback: ReactNode;
}) {
  const sections = splitCmsSections(page.content, 3);
  const sharedReviews = testimonials?.items.length ? <Testimonials group={testimonials} /> : null;
  const closingSections = (
    <>
      {faq?.items.length ? <Faq group={faq} image={faqPhoto} /> : null}
      <StoreAssurances />
    </>
  );
  if (!sections) return <>{fallback}{sharedReviews}{closingSections}</>;

  const [hero, reasons, reviews] = sections;
  const heading = /^(celebrate the bond of love with)\s+(premium)\s+(rakhis)\s+(.+)$/i.exec(hero.title);
  const shop = `/${market}/collections/all-rakhi`;
  const copy = (html: string) => <StoreContent html={html} testimonialEmbeds={page.testimonialEmbeds} />;

  return (
    <article className="rakhi-page" aria-labelledby="rakhi-title">
      <header className="rakhi-hero">
        <picture className="rakhi-hero-art">
          <source media="(min-width: 861px)" srcSet={rakhiPhoto.src} width={rakhiPhoto.width} height={rakhiPhoto.height} />
          <img src={art + "hero-mobile.webp"} alt={rakhiPhoto.alt} width={800} height={549} fetchPriority="high" />
        </picture>
        <div className="rakhi-frame rakhi-hero-layout">
          <div className="rakhi-copy">
            <h1 id="rakhi-title" className="th-title rakhi-title">
              {heading ? <>
                <span className="rakhi-kicker">{heading[1]}</span>{" "}
                <span className="rakhi-display"><span className="acc">{heading[2]}</span>{" "}{heading[3]}</span>{" "}{heading[4]}
              </> : hero.title}
            </h1>
            {plainText(hero.html) === legacyIntro
              ? <p className="rakhi-description">Handcrafted designer rakhis delivered across Ontario, Toronto &amp; Vancouver</p>
              : copy(hero.html)}
            <Link className="tbtn" href={shop}>Shop Now</Link>
          </div>
        </div>
      </header>

      <section className="rakhi-section rakhi-collections" aria-labelledby="rakhi-featured">
        <h2 id="rakhi-featured" className="th-title rakhi-title"><span className="rakhi-display acc">Featured</span> Collection</h2>
        <p className="rakhi-kicker">Find Your Perfect Rakhi</p>
        <div className="th-cards2">
          {collections.map(({ label, image, tag, width, height, alt }) => (
            <Link className="th-card2" key={image} href={tag ? `${shop}?${new URLSearchParams({ tag })}` : shop}>
              <img src={art + image + ".webp"} alt={alt} width={width} height={height} loading="lazy" />
              <span className="th-ribbon"><span>{label}</span></span>
            </Link>
          ))}
        </div>
      </section>

      <section className="rakhi-section" aria-labelledby="rakhi-reasons">
        <h2 id="rakhi-reasons" className="th-title rakhi-title">
          {reasons.title.toLowerCase() === "why choose utsav vibes"
            ? <>Why Choose <span className="rakhi-display"><span className="acc">Utsav</span> Vibes</span></>
            : reasons.title}
        </h2>
        {plainText(reasons.html) === legacyFeatures
          ? <p className="rakhi-kicker">Divine Craftsmanship Meets Environmental Consciousness</p>
          : copy(reasons.html)}
        <ul className="rakhi-cards">
          {features.map(({ title, image }) => (
            <li className="rakhi-card th-bevel" key={title}>
              <img src={image} alt="" width={94} height={94} loading="lazy" />
              <h3>{title}</h3>
            </li>
          ))}
        </ul>
      </section>

      {sharedReviews ?? (
        <section className="rakhi-section" aria-labelledby="rakhi-reviews">
          <h2 id="rakhi-reviews" className="th-title rakhi-title">{reviews.title}</h2>
          {copy(reviews.html)}
        </section>
      )}
      {closingSections}
    </article>
  );
}
