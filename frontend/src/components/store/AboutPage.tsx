import { DomUtils, ElementType, parseDocument } from "htmlparser2";
import Link from "next/link";
import type { ReactNode } from "react";
import type { CmsPage } from "@/lib/store";
import { leadingLabel, splitCmsIntro, splitCmsSections } from "@/lib/cmsSections";
import { StoreContent } from "./StoreContent";

const art = "/theme/about/";
export const aboutShareImage = art + "hero-background.webp";
const valueIcons = ["quality", "relationships", "community"];

function valueCards(html: string) {
  const list = parseDocument(html).children.filter((node) => node.type !== "text" || node.data.trim());
  const [items] = list;
  if (list.length !== 1 || items.type !== ElementType.Tag || !["ul", "ol"].includes(items.name)) return null;
  const entries = DomUtils.getChildren(items).filter((node) => node.type !== "text" || node.data.trim());

  return entries.map((item) => {
    if (item.type !== ElementType.Tag || item.name !== "li") return null;
    const lead = leadingLabel(item, ["strong", "b"]);
    if (!lead) return null;
    const copy = item.children.slice(item.children.indexOf(lead.label) + 1);
    return { title: lead.title, html: copy.map((node) => DomUtils.getOuterHTML(node)).join("").trim() };
  });
}

function highlight(title: string, phrase: string, className = "acc"): ReactNode {
  const start = title.toLowerCase().indexOf(phrase.toLowerCase());
  if (start === -1) return title;
  const end = start + phrase.length;
  return <>{title.slice(0, start)}<span className={`about-display ${className}`}>{title.slice(start, end)}</span>{title.slice(end)}</>;
}

export function AboutPage({ page, market, fallback }: { page: CmsPage; market: string; fallback: ReactNode }) {
  const sections = splitCmsSections(page.content, 5);
  if (!sections) return fallback;

  const [hero, story, values, mission, founder] = sections;
  const cards = valueCards(values.html);
  const missionCopy = splitCmsIntro(mission.html, ["strong", "b"]);
  const founderCopy = splitCmsIntro(founder.html, ["em", "i"]);
  const shop = `/${market}/collections/all-eco-friendly-ganesha-2026`;
  const copy = (html: string) => <StoreContent html={html} testimonialEmbeds={page.testimonialEmbeds} />;

  return (
    <article className="about-page" aria-labelledby="about-title">
      <header className="about-band about-hero">
        <picture className="about-hero-art">
          <source media="(min-width: 861px)" srcSet={aboutShareImage} width={1920} height={934} />
          <img src={art + "hero.webp"} alt="Blue Ganesh murti with a floral toran and rakhis" width={954} height={832} fetchPriority="high" />
        </picture>
        <div className="about-frame about-hero-layout">
          <div className="about-copy">
            <p className="about-kicker">Our Story</p>
            <h1 id="about-title" className="th-title about-title">{highlight(hero.title, "From missing")}</h1>
            {copy(hero.html)}
            <Link className="tbtn" href={shop}>Shop Now</Link>
          </div>
        </div>
      </header>

      <section className="about-section about-split about-image-first" aria-labelledby="about-story">
        <div className="about-copy">
          <h2 id="about-story" className="th-title about-title">{highlight(story.title, "Utsav Vibe")}{story.title.toLowerCase() === "why we started utsav vibe" ? <span className="about-display acc">?</span> : null}</h2>
          {copy(story.html)}
          <Link className="tbtn" href={shop}>Shop Now</Link>
        </div>
        <img className="about-art" src={art + "story.webp"} alt="Ganesh murti beneath a floral mandap" width={960} height={977} loading="lazy" />
      </section>

      <section className="about-section about-values" aria-labelledby="about-values">
        <h2 id="about-values" className="th-title about-title">
          {values.title.toLowerCase() === "why families choose utsav vibe"
            ? <>Why <span className="about-display acc">Families Choose</span><br /><span className="about-display">Utsav Vibe</span></>
            : highlight(values.title, "Families Choose")}
        </h2>
        {cards?.length === valueIcons.length && cards.every((card) => card !== null)
          ? <ul className="about-cards">
            {cards.map((card, index) => (
              <li className="about-card th-bevel" key={valueIcons[index]}>
                <img src={art + valueIcons[index] + ".webp"} alt="" width={158} height={157} loading="lazy" />
                <h3>{card.title}</h3>
                {copy(card.html)}
              </li>
            ))}
          </ul>
          : copy(values.html)}
      </section>

      <section className="about-band about-mission" aria-labelledby="about-mission">
        <div className="about-frame about-section about-split">
          <div className="about-copy">
            <p className="about-kicker acc">Our Mission</p>
            <h2 id="about-mission" className="th-title about-title">{mission.title}</h2>
            {missionCopy.title && <p className="about-subtitle">{missionCopy.title}</p>}
            {copy(missionCopy.html)}
          </div>
          <img className="about-art" src={art + "mission.webp"} alt="Ganesh murti framed by palm leaves and pink flowers" width={850} height={925} loading="lazy" />
        </div>
      </section>

      <section className="about-section about-split about-image-first about-founder" aria-labelledby="about-founder">
        <div className="about-copy">
          <h2 id="about-founder" className="th-title about-title">{highlight(founder.title, "Pearl")}</h2>
          {founderCopy.title && <p className="about-subtitle">{founderCopy.title}</p>}
          {copy(founderCopy.html)}
        </div>
        <img className="about-art" src={art + "pearl-mistry.webp"} alt="Pearl Mistry, founder of Utsav Vibe" width={741} height={828} loading="lazy" />
      </section>
    </article>
  );
}
