import { DomUtils, ElementType, parseDocument } from "htmlparser2";
import type { FestivalSectionInput } from "./festivalPages.js";
import { escapeHtml } from "./html.js";
import { extractIntro } from "./cmsContent.js";

type Content = { title: string; html: string };
const collection = "/collections/all-eco-friendly-ganesha-2026";
const art = "/theme/ganesha/";
const heroAlt = "Three handcrafted Ganesh murtis dressed for Ganesh Chaturthi";
const materialIcons = ["hand-mad", "sustainable-livin", "cultural-diversit"];

function removeShopLink(html: string) {
  const { children } = parseDocument(html, { withStartIndices: true, withEndIndices: true });
  const link = DomUtils.findOne((node) => node.name === "a"
    && node.attribs.href?.replace(/^\/[a-z]{2}(?=\/collections\/)/i, "") === collection, children);
  if (!link) return html;
  return html.slice(0, link.startIndex!).trimEnd() + html.slice(link.endIndex! + 1).replace(/^\./, "");
}

function materialsCards(html: string) {
  const nodes = parseDocument(html).children.filter((node) => node.type !== ElementType.Text || node.data.trim());
  const [list] = nodes;
  if (nodes.length !== 1 || list?.type !== ElementType.Tag || list.name !== "ul") return [];
  const items = list.children.filter((node) => node.type !== ElementType.Text || node.data.trim());
  if (items.length !== materialIcons.length) return [];

  const cards = items.map((item, index) => {
    if (item.type !== ElementType.Tag || item.name !== "li") return null;
    const lead = item.children.find((node) => node.type !== ElementType.Text || node.data.trim());
    if (lead?.type !== ElementType.Tag || !["strong", "b"].includes(lead.name)) return null;
    const title = DomUtils.textContent(lead).trim().replace(/:$/, "");
    if (!title) return null;
    const description = item.children.slice(item.children.indexOf(lead) + 1);
    const points = description.every((node) => node.type === ElementType.Text)
      ? DomUtils.textContent(description).trim().replace(/\.$/, "").split(/,\s+/).filter(Boolean)
      : [];
    return {
      id: materialIcons[index], title, href: "",
      image: { src: "/theme/" + materialIcons[index] + ".webp", alt: "", width: 94, height: 94 },
      html: points.length
        ? "<ul>" + points.map((point) => "<li>" + escapeHtml(point.replace(/^a chemical-free/i, "Chemical-free")) + "</li>").join("") + "</ul>"
        : DomUtils.getOuterHTML(description).trim(),
    };
  });
  return cards.every((card) => card !== null) ? cards : [];
}

export function ganeshaSections([hero, materials, guide]: Content[]): FestivalSectionInput[] {
  const split = /^(eco-friendly ganesh idols for)\s+(canadian)\s+(.+)$/i.exec(hero.title);
  const materialsCopy = extractIntro(materials, ["strong", "b"]);
  const guideCopy = extractIntro(guide, ["em", "i", "strong", "b"]);
  const items = materialsCards(materialsCopy.html);
  const defaultMaterialsTitle = materials.title.toLowerCase() === "why choose utsav vibes";
  const defaultGuideTitle = /^eco-friendly visarjan guide$/i.test(guide.title);

  return [
    {
      id: "ganesha-title", kind: "hero", visible: true, title: split?.[3] ?? hero.title,
      smallTitle: split?.[1] ?? "", accent: split?.[2] ?? "",
      image: { src: art + "hero.webp", alt: heroAlt, width: 1920, height: 934 },
      mobileImage: { src: art + "hero-mobile.webp", alt: heroAlt, width: 800, height: 564 },
      html: removeShopLink(hero.html), button: "Shop Now", href: collection,
    },
    {
      id: "ganesha-materials", kind: "features", visible: true, columns: 3, items,
      title: defaultMaterialsTitle ? "Vibes" : materials.title, accent: defaultMaterialsTitle ? "Why Choose Utsav" : undefined,
      smallTitle: materialsCopy.smallTitle, html: items.length ? "" : materialsCopy.html,
    },
    {
      id: "ganesha-guide", kind: "guide", visible: true, columns: 2,
      title: defaultGuideTitle ? "Visarjan Guide" : guide.title, accent: defaultGuideTitle ? "Eco-Friendly" : undefined,
      ...guideCopy,
      items: [
        ["water-vessel", "Water-filled visarjan vessel decorated with flower petals"],
        ["ganesh-arti", "Family offering Ganesh Arti and sweets at home"],
        ["visarjan", "Family gently lowering a Ganesh murti into the visarjan vessel"],
      ].map(([id, alt]) => ({ id, image: { src: art + id + ".webp", alt, width: 800, height: 605 } })),
    },
  ];
}
