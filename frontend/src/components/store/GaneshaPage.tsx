import { DomUtils, ElementType, parseDocument } from "htmlparser2";
import Link from "next/link";
import type { ReactNode } from "react";
import { leadingLabel, splitCmsIntro, splitCmsSections } from "@/lib/cmsSections";
import type { CmsPage, HomeTestimonials, StoreFaq } from "@/lib/store";
import { Faq, ganeshaFaqImage } from "./HomeSections";
import { StoreAssurances } from "./StoreAssurances";
import { StoreContent } from "./StoreContent";
import { Testimonials } from "./Testimonials";

const art = "/theme/ganesha/";
const collection = "/collections/all-eco-friendly-ganesha-2026";
export const ganeshaPhoto = {
  src: art + "hero.webp",
  width: 1920,
  height: 934,
  alt: "Three handcrafted Ganesh murtis dressed for Ganesh Chaturthi",
};
const guidePhotos = [
  { src: art + "water-vessel.webp", alt: "Water-filled visarjan vessel decorated with flower petals" },
  { src: art + "ganesh-arti.webp", alt: "Family offering Ganesh Arti and sweets at home" },
  { src: art + "visarjan.webp", alt: "Family gently lowering a Ganesh murti into the visarjan vessel" },
];
const icons = ["hand-mad", "sustainable-livin", "cultural-diversit"];


function heroCopy(html: string) {
  const { children } = parseDocument(html, { withStartIndices: true, withEndIndices: true });
  const link = DomUtils.findOne((node) => node.name === "a"
    && node.attribs.href?.replace(/^\/[a-z]{2}(?=\/collections\/)/i, "") === collection, children);
  if (!link) return html;
  // The themed button replaces the original inline collection link.
  return html.slice(0, link.startIndex!).trimEnd() + html.slice(link.endIndex! + 1).replace(/^\./, "");
}

function materialsCards(html: string) {
  const nodes = parseDocument(html).children.filter((node) => node.type !== "text" || node.data.trim());
  const [list] = nodes;
  if (nodes.length !== 1 || list.type !== ElementType.Tag || list.name !== "ul") return null;
  const items = list.children.filter((node) => node.type !== "text" || node.data.trim());
  if (items.length !== icons.length) return null;

  return items.map((item) => {
    if (item.type !== ElementType.Tag || item.name !== "li") return null;
    const lead = leadingLabel(item, ["strong", "b"]);
    if (!lead) return null;
    const description = item.children.slice(item.children.indexOf(lead.label) + 1);
    if (description.every((node) => node.type === "text")) {
      const points = description.map((node) => node.data).join("").trim().replace(/\.$/, "").split(/,\s+/);
      if (points.some(Boolean)) return { title: lead.title.replace(/:$/, ""), points, html: "" };
    }
    return { title: lead.title.replace(/:$/, ""), points: [], html: description.map((node) => DomUtils.getOuterHTML(node)).join("") };
  });
}

export function GaneshaPage({ page, market, testimonials, faq, fallback }: {
  page: CmsPage;
  market: string;
  testimonials: HomeTestimonials | null;
  faq: StoreFaq | null;
  fallback: ReactNode;
}) {
  const supportingSections = (
    <>
      {testimonials?.items.length ? <Testimonials group={testimonials} /> : null}
      {faq?.items.length ? <Faq group={faq} image={ganeshaFaqImage} /> : null}
      <StoreAssurances />
    </>
  );
  const sections = splitCmsSections(page.content, 3);
  if (!sections) return <>{fallback}{supportingSections}</>;

  const [hero, materials, guide] = sections;
  const materialsCopy = splitCmsIntro(materials.html, ["strong", "b"]);
  const guideCopy = splitCmsIntro(guide.html, ["em", "i", "strong", "b"]);
  const cards = materialsCards(materialsCopy.html);
  const heroTitle = /^(eco-friendly ganesh idols for)\s+(canadian)\s+(.+)$/i.exec(hero.title);
  const copy = (html: string) => <StoreContent html={html} testimonialEmbeds={page.testimonialEmbeds} />;

  return (
    <article className="ganesha-page" aria-labelledby="ganesha-title">
      <header className="ganesha-band ganesha-hero">
        <picture className="ganesha-hero-art">
          <source media="(min-width: 861px)" srcSet={ganeshaPhoto.src} width={ganeshaPhoto.width} height={ganeshaPhoto.height} />
          <img src={art + "hero-mobile.webp"} alt={ganeshaPhoto.alt} width={800} height={564} fetchPriority="high" />
        </picture>
        <div className="ganesha-frame ganesha-hero-layout">
          <div className="ganesha-copy">
            <h1 id="ganesha-title" className="th-title ganesha-title">
              {heroTitle
                ? <><span className="ganesha-kicker">Eco-Friendly Ganesh Idols for</span>{" "}<span className="ganesha-display acc">{heroTitle[2]}</span>{" "}{heroTitle[3]}</>
                : hero.title}
            </h1>
            {copy(heroCopy(hero.html))}
            <Link className="tbtn" href={`/${market}${collection}`}>Shop Now</Link>
          </div>
        </div>
      </header>

      <section className="ganesha-section ganesha-materials" aria-labelledby="ganesha-materials">
        <h2 id="ganesha-materials" className="th-title ganesha-title">
          {materials.title.toLowerCase() === "why choose utsav vibes"
            ? <>Why Choose <span className="ganesha-display"><span className="acc">Utsav</span> Vibes</span></>
            : materials.title}
        </h2>
        {materialsCopy.title && <p className="ganesha-kicker">{materialsCopy.title}</p>}
        {cards?.every((card) => card !== null) ? (
          <ul className="ganesha-cards">
            {cards.map((card, index) => (
              <li className="ganesha-card th-bevel" key={icons[index]}>
                <img src={`/theme/${icons[index]}.webp`} alt="" width={94} height={94} loading="lazy" />
                <h3>{card.title}</h3>
                {card.points.length ? <ul className="ganesha-points">
                  {card.points.map((point, index) => <li key={index}>{point.replace(/^a chemical-free/i, "Chemical-free")}</li>)}
                </ul> : copy(card.html)}
              </li>
            ))}
          </ul>
        ) : copy(materialsCopy.html)}
      </section>

      <section className="ganesha-band ganesha-guide" aria-labelledby="ganesha-guide">
        <div className="ganesha-frame ganesha-section ganesha-guide-layout">
          <div className="ganesha-copy">
            <h2 id="ganesha-guide" className="th-title ganesha-title">
              {/^(eco-friendly) (visarjan guide)$/i.test(guide.title)
                ? <><span className="ganesha-display acc">Eco-Friendly</span>{" "}<br />Visarjan Guide</>
                : guide.title}
            </h2>
            {guideCopy.title && <p className="ganesha-kicker">{guideCopy.title}</p>}
            {copy(guideCopy.html)}
          </div>
          <div className="ganesha-guide-photos th-bevel">
            {guidePhotos.map((photo, index) => (
              <figure key={photo.src}>
                <img {...photo} width={800} height={605} loading="lazy" />
                <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              </figure>
            ))}
          </div>
        </div>
      </section>

      {supportingSections}
    </article>
  );
}
