import Link from "next/link";
import type { CSSProperties } from "react";
import type { PublicFestivalSection } from "@/lib/festivalPages";
import { menuHref } from "@/lib/store";
import { StoreContent } from "./StoreContent";

function Heading({ section, primary = false }: {
  section: Exclude<PublicFestivalSection, { kind: "assurances" }>;
  primary?: boolean;
}) {
  const { kind, id, smallTitle, accent, title, beforeAccent } = section;
  const HeadingTag = primary ? "h1" : "h2";
  const splitLine = kind === "features" && accent && title;
  return <>
    {kind === "hero" && smallTitle && <p className="about-kicker">{smallTitle}</p>}
    {kind === "imageText" && section.eyebrow && <p className="about-kicker acc">{section.eyebrow}</p>}
    <HeadingTag id={id} className="th-title about-title">
      {beforeAccent}{beforeAccent && (accent || title) && " "}
      {accent && <span className="about-display acc">{accent}</span>}
      {splitLine ? <><br /><span className="about-display">{title}</span></> : <>{accent && title && " "}{title}</>}
    </HeadingTag>
    {kind !== "hero" && smallTitle && <p className="about-subtitle">{smallTitle}</p>}
  </>;
}

function Section({ section, market, primary }: { section: PublicFestivalSection; market: string; primary: boolean }) {
  const { id, kind } = section;
  if (kind === "assurances" || kind === "guide") return null;
  const copy = section.html ? <StoreContent html={section.html} testimonialEmbeds={section.testimonialEmbeds} /> : null;
  const heading = <Heading section={section} primary={primary} />;
  const button = "button" in section && section.button && section.href &&
    <Link className="tbtn" href={menuHref(market, section.href)}>{section.button}</Link>;

  if (kind === "hero") {
    const { image, mobileImage } = section;
    const mobile = mobileImage.src ? mobileImage : image;
    return (
      <header className={`about-band about-hero${mobile.src ? "" : " about-hero-without-art"}`}>
        {mobile.src && <picture className="about-hero-art">
          {image.src && mobileImage.src && <source media="(min-width: 861px)" srcSet={image.src} width={image.width} height={image.height} />}
          <img {...mobile} fetchPriority={primary ? "high" : undefined} />
        </picture>}
        <div className="about-frame about-hero-layout">
          <div className="about-copy">{heading}{copy}{button}</div>
        </div>
      </header>
    );
  }

  if (kind === "imageText") {
    const { image, imageFirst, band } = section;
    const layout = `about-section about-split${!image.src ? " about-without-art" : imageFirst ? " about-image-first" : ""}`;
    const content = <>
      <div className="about-copy">{heading}{copy}{button}</div>
      {image.src && <img className="about-art" {...image} loading="lazy" />}
    </>;
    return band
      ? <section className="about-band about-mission" aria-labelledby={id}><div className={`about-frame ${layout}`}>{content}</div></section>
      : <section className={id === "about-founder" ? layout + " about-founder" : layout} aria-labelledby={id}>{content}</section>;
  }

  if (kind === "text") return <section className="about-section" aria-labelledby={id}>{heading}{copy}</section>;

  const cards = section.items.filter(({ title, image, html }) => title || image.src || html);
  const style = { "--about-columns": section.columns } as CSSProperties;
  return (
    <section className="about-section about-values" aria-labelledby={id}>
      {heading}{copy}
      {cards.length > 0 && <ul className="about-cards" style={style}>
        {cards.map(({ id, image, title, html, href }) => {
          const card = <>
            {image.src && <img {...image} loading="lazy" />}
            {title && <h3>{title}</h3>}
          </>;
          return <li key={id} className="about-card th-bevel">
            {href ? <Link href={menuHref(market, href)}>{card}</Link> : card}
            {html && <StoreContent html={html} />}
          </li>;
        })}
      </ul>}
    </section>
  );
}

export function AboutPage({ sections, market, title }: {
  sections: PublicFestivalSection[];
  market: string;
  title: string;
}) {
  const primary = sections.find(({ kind }) => kind === "hero")?.id;
  return (
    <article className="about-page" aria-label={title}>
      {!primary && <h1 className="about-visually-hidden">{title}</h1>}
      {sections.map((section) => <Section key={section.id} section={section} market={market} primary={section.id === primary} />)}
    </article>
  );
}
