import { DomUtils, ElementType, parseDocument } from "htmlparser2";
import { extractIntro } from "./cmsContent.js";
import type { FestivalSectionInput } from "./festivalPages.js";

type Content = { title: string; html: string };
const art = "/theme/about/";
const shop = "/collections/all-eco-friendly-ganesha-2026";
const valueIcons = ["quality", "relationships", "community"];

function titleParts(title: string, phrase?: string) {
  const start = phrase ? title.toLowerCase().indexOf(phrase.toLowerCase()) : -1;
  if (start < 0 || !phrase) return { title, accent: "", beforeAccent: "" };
  const end = start + phrase.length;
  return {
    title: title.slice(end).trim(),
    accent: title.slice(start, end),
    beforeAccent: title.slice(0, start).trim(),
  };
}

function valueCards(html: string) {
  const nodes = parseDocument(html).children.filter((node) => node.type !== ElementType.Text || node.data.trim());
  const [list] = nodes;
  if (nodes.length !== 1 || list?.type !== ElementType.Tag || !["ul", "ol"].includes(list.name)) return [];
  const items = list.children.filter((node) => node.type !== ElementType.Text || node.data.trim());
  if (items.length !== valueIcons.length) return [];
  const cards = items.map((item, index) => {
    if (item.type !== ElementType.Tag || item.name !== "li") return null;
    const lead = item.children.find((node) => node.type !== ElementType.Text || node.data.trim());
    if (lead?.type !== ElementType.Tag || !["strong", "b"].includes(lead.name)) return null;
    const title = DomUtils.textContent(lead).trim().replace(/\.$/, "");
    if (!title || title.length > 200) return null;
    const id = valueIcons[index];
    return {
      id, title, href: "",
      image: { src: art + id + ".webp", alt: "", width: 158, height: 157 },
      html: DomUtils.getOuterHTML(item.children.slice(item.children.indexOf(lead) + 1)).trim(),
    };
  });
  return cards.every((card) => card !== null) ? cards : [];
}

export function aboutSections([hero, story, values, mission, founder]: Content[]): FestivalSectionInput[] {
  const cards = valueCards(values.html);
  const storyTitle = titleParts(story.title, "Utsav Vibe");
  if (story.title.toLowerCase() === "why we started utsav vibe") storyTitle.accent += "?";
  return [
    {
      id: "about-title", kind: "hero", visible: true, ...titleParts(hero.title, "From missing"),
      smallTitle: "Our Story", html: hero.html, button: "Shop Now", href: shop,
      image: { src: art + "hero-background.webp", alt: "Ganesh murti, floral toran, and rakhis from Utsav Vibe", width: 1920, height: 934 },
      mobileImage: { src: art + "hero.webp", alt: "Blue Ganesh murti with a floral toran and rakhis", width: 954, height: 832 },
    },
    {
      id: "about-story", kind: "imageText", visible: true, ...storyTitle,
      smallTitle: "", eyebrow: "", html: story.html, button: "Shop Now", href: shop, imageFirst: true, band: false,
      image: { src: art + "story.webp", alt: "Ganesh murti beneath a floral mandap", width: 960, height: 977 },
    },
    {
      id: "about-values", kind: "features", visible: true, ...titleParts(values.title, "Families Choose"),
      smallTitle: "", html: cards.length ? "" : values.html, columns: 3, items: cards,
    },
    {
      id: "about-mission", kind: "imageText", visible: true, ...titleParts(mission.title),
      ...extractIntro(mission, ["strong", "b"]), eyebrow: "Our Mission", imageFirst: false, band: true, button: "", href: "",
      image: { src: art + "mission.webp", alt: "Ganesh murti framed by palm leaves and pink flowers", width: 850, height: 925 },
    },
    {
      id: "about-founder", kind: "imageText", visible: true, ...titleParts(founder.title, "Pearl"),
      ...extractIntro(founder, ["em", "i"]), eyebrow: "", imageFirst: true, band: false, button: "", href: "",
      image: { src: art + "pearl-mistry.webp", alt: "Pearl Mistry, founder of Utsav Vibe", width: 741, height: 828 },
    },
  ];
}
