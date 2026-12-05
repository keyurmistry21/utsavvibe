import Link from "next/link";
import { Fragment } from "react";
import type { CSSProperties } from "react";
import type { PublicFestivalSection } from "@/lib/festivalPages";
import { menuHref, type HomeTestimonials, type StoreFaq } from "@/lib/store";
import { Faq } from "./HomeSections";
import { StoreAssurances } from "./StoreAssurances";
import { StoreContent } from "./StoreContent";
import { Testimonials } from "./Testimonials";

function SectionHeading({ section, primary = false }: {
  section: Exclude<PublicFestivalSection, { kind: "assurances" }>;
  primary?: boolean;
}) {
  const { id, kind, smallTitle, accent, title } = section;
  const Heading = kind === "hero" && primary ? "h1" : "h2";
  const subtitle = smallTitle && <p className="rakhi-kicker">{smallTitle}</p>;
  return <>
    {Heading === "h1" && subtitle}
    <Heading id={id} className="th-title rakhi-title">
      {accent && <span className="rakhi-display acc">{accent}</span>}
      {accent && title && " "}
      {title}
    </Heading>
    {Heading === "h2" && subtitle}
  </>;
}

function Section({ section, market, primary }: { section: PublicFestivalSection; market: string; primary: boolean }) {
  const { id, kind } = section;
  const copy = "html" in section && section.html
    ? <StoreContent html={section.html} testimonialEmbeds={section.testimonialEmbeds} />
    : null;

  if (kind === "hero") {
    const { image, mobileImage, button, href } = section;
    const small = mobileImage.src ? mobileImage : image;
    return (
      <header className={"rakhi-hero" + (small.src ? "" : " rakhi-hero-without-art")}>
        {small.src && <picture className="rakhi-hero-art">
          {image.src && mobileImage.src && <source media="(min-width: 861px)" srcSet={image.src} width={image.width} height={image.height} />}
          <img {...small} fetchPriority="high" />
        </picture>}
        <div className="rakhi-frame rakhi-hero-layout">
          <div className="rakhi-copy">
            <SectionHeading section={section} primary={primary} />
            {copy}
            {button && href && <Link className="tbtn" href={menuHref(market, href)}>{button}</Link>}
          </div>
        </div>
      </header>
    );
  }

  if (kind === "text") {
    return <section className="rakhi-section" aria-labelledby={id}><SectionHeading section={section} />{copy}</section>;
  }

  if (kind === "guide" || kind === "imageText") return null;

  const grid = { "--rakhi-columns": section.columns } as CSSProperties;
  if (kind === "assurances") return <StoreAssurances section={section} className="rakhi-grid" style={grid} />;

  const isCollection = kind === "collections";
  const cards = section.items.filter(({ title, image, html }) => title || image.src || html);
  return (
    <section className={`rakhi-section${isCollection ? " rakhi-collections" : ""}`} aria-labelledby={id}>
      <SectionHeading section={section} />
      {copy}
      {cards.length > 0 && (
        <ul className={isCollection ? "th-cards2 rakhi-grid" : "rakhi-cards rakhi-grid"} style={grid}>
          {cards.map(({ id, image, title, href, html }) => {
            const body = <>
              {image.src && <img {...image} loading="lazy" />}
              {title && (isCollection ? <span className="th-ribbon"><span>{title}</span></span> : <h3>{title}</h3>)}
            </>;
            return (
              <li key={id} className={isCollection ? "rakhi-collection-card" : "rakhi-card th-bevel"}>
                {href
                  ? <Link className={isCollection ? "th-card2" : undefined} href={menuHref(market, href)}>{body}</Link>
                  : isCollection ? <div className="th-card2">{body}</div> : body}
                {html && <StoreContent html={html} />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const faqImage = {
  src: "/theme/rakhi/faq.webp",
  alt: "Bhaiya-Bhabhi rakhi sets on white fabric",
  width: 750,
  height: 663,
};

export function RakhiPage({ sections, market, title, faq, testimonials }: {
  sections: PublicFestivalSection[];
  market: string;
  title: string;
  faq: StoreFaq | null;
  testimonials: HomeTestimonials | null;
}) {
  const primary = sections.find(({ kind }) => kind === "hero")?.id;
  const assurances = sections.findIndex(({ kind }) => kind === "assurances");
  const shared = <>
    {testimonials?.items.length ? <Testimonials group={testimonials} /> : null}
    {faq?.items.length ? <Faq group={faq} image={faqImage} /> : null}
  </>;
  return (
    <article className="rakhi-page" aria-label={title}>
      {!primary && <h1 className="rakhi-visually-hidden">{title}</h1>}
      {sections.map((section, index) => (
        <Fragment key={section.id}>
          {index === assurances && shared}
          <Section section={section} market={market} primary={section.id === primary} />
        </Fragment>
      ))}
      {assurances < 0 && shared}
    </article>
  );
}
