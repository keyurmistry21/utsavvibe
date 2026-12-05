import Link from "next/link";
import { Fragment, type CSSProperties } from "react";
import type { PublicFestivalSection } from "@/lib/festivalPages";
import { menuHref, type HomeTestimonials, type StoreFaq } from "@/lib/store";
import { Faq, ganeshaFaqImage } from "./HomeSections";
import { StoreAssurances } from "./StoreAssurances";
import { StoreContent } from "./StoreContent";
import { Testimonials } from "./Testimonials";

function Heading({ section, primary = false }: {
  section: Exclude<PublicFestivalSection, { kind: "assurances" }>;
  primary?: boolean;
}) {
  const { kind, id, accent, title, smallTitle } = section;
  const Tag = primary ? "h1" : "h2";
  const subtitle = smallTitle && <p className="ganesha-kicker">{smallTitle}</p>;
  return <>
    {primary && subtitle}
    <Tag id={id} className="th-title ganesha-title">
      {accent && <span className="ganesha-display acc">{accent}</span>}
      {accent && title && (kind === "guide" ? <br /> : " ")}
      {title}
    </Tag>
    {!primary && subtitle}
  </>;
}

function Section({ section, market, primary }: { section: PublicFestivalSection; market: string; primary: boolean }) {
  const { id, kind } = section;
  const copy = "html" in section && section.html
    ? <StoreContent html={section.html} testimonialEmbeds={section.testimonialEmbeds} />
    : null;

  if (kind === "hero") {
    const { image, mobileImage, button, href } = section;
    const mobile = mobileImage.src ? mobileImage : image;
    return (
      <header className={`ganesha-band ganesha-hero${mobile.src ? "" : " ganesha-hero-without-art"}`}>
        {mobile.src && <picture className="ganesha-hero-art">
          {image.src && mobileImage.src && <source media="(min-width: 861px)" srcSet={image.src} width={image.width} height={image.height} />}
          <img {...mobile} fetchPriority={primary ? "high" : undefined} />
        </picture>}
        <div className="ganesha-frame ganesha-hero-layout">
          <div className="ganesha-copy">
            <Heading section={section} primary={primary} />
            {copy}
            {button && href && <Link className="tbtn" href={menuHref(market, href)}>{button}</Link>}
          </div>
        </div>
      </header>
    );
  }

  if (kind === "text") {
    return <section className="ganesha-section ganesha-materials" aria-labelledby={id}><Heading section={section} />{copy}</section>;
  }

  if (kind === "imageText") return null;

  const grid = { "--ganesha-columns": section.columns } as CSSProperties;
  if (kind === "assurances") return <StoreAssurances section={section} className="ganesha-grid" style={grid} />;

  if (kind === "guide") {
    const photos = section.items.filter(({ image }) => image.src);
    const mosaic = photos.length === 3 && section.columns === 2;
    return (
      <section className="ganesha-band ganesha-guide" aria-labelledby={id}>
        <div className={`ganesha-frame ganesha-section ganesha-guide-layout${photos.length ? "" : " without-photos"}`}>
          <div className="ganesha-copy"><Heading section={section} />{copy}</div>
          {photos.length > 0 && <div className={`ganesha-guide-photos ganesha-grid th-bevel${mosaic ? " mosaic" : ""}`} style={grid}>
            {photos.map(({ id, image }, index) => (
              <figure key={id}>
                <img {...image} loading="lazy" />
                <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              </figure>
            ))}
          </div>}
        </div>
      </section>
    );
  }

  const cards = section.items.filter(({ title, image, html }) => title || image.src || html);
  return (
    <section className="ganesha-section ganesha-materials" aria-labelledby={id}>
      <Heading section={section} />
      {copy}
      {cards.length > 0 && <ul className="ganesha-cards ganesha-grid" style={grid}>
        {cards.map(({ id, title, image, html, href }) => {
          const card = <>
            {image.src && <img {...image} loading="lazy" />}
            {title && <h3>{title}</h3>}
          </>;
          return <li className="ganesha-card th-bevel" key={id}>
            {href ? <Link href={menuHref(market, href)}>{card}</Link> : card}
            {html && <StoreContent html={html} />}
          </li>;
        })}
      </ul>}
    </section>
  );
}

export function GaneshaPage({ sections, market, title, testimonials, faq }: {
  sections: PublicFestivalSection[];
  market: string;
  title: string;
  testimonials: HomeTestimonials | null;
  faq: StoreFaq | null;
}) {
  const primary = sections.find(({ kind }) => kind === "hero")?.id;
  const assurances = sections.findIndex(({ kind }) => kind === "assurances");
  const shared = <>
    {testimonials?.items.length ? <Testimonials group={testimonials} /> : null}
    {faq?.items.length ? <Faq group={faq} image={ganeshaFaqImage} /> : null}
  </>;
  return (
    <article className="ganesha-page" aria-label={title}>
      {!primary && <h1 className="ganesha-visually-hidden">{title}</h1>}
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
