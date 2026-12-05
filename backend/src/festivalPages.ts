import { randomUUID } from "node:crypto";
import { aboutSections } from "./aboutDefaults.js";
import { DomUtils, ElementType, parseDocument } from "htmlparser2";
import { z } from "zod";
import { parseJson, prisma } from "./db.js";
import { ganeshaSections } from "./ganeshaDefaults.js";
import { expandFaqShortcodes } from "./faq.js";
import { sanitizeDescription } from "./html.js";
import { expandTestimonialShortcodes } from "./testimonials.js";

const text = (max: number) => z.string().trim().max(max);
const id = z.string().regex(/^[a-z0-9-]{1,80}$/);
const rich = z.string().max(200_000).transform(sanitizeDescription);
const image = z.object({
  src: text(300).refine((value) => !value || /^\/(?:theme|uploads)\/(?:[\w-]+\/)*[\w.-]+\.(?:webp|jpe?g|png|gif|avif)$/i.test(value), "Choose a store image"),
  alt: text(200),
  width: z.number().int().min(1).max(10000).optional(),
  height: z.number().int().min(1).max(10000).optional(),
});
const href = text(500).refine((value) => !value ||
  (/^\/(?!\/)[^\s\\]*$/.test(value)) ||
  (/^https:\/\/[^\s\\]+$/i.test(value) && URL.canParse(value)),
"Use a store path such as /collections/all-rakhi or a full HTTPS link");
const base = z.object({ id, title: text(200).min(1, "Enter a section title"), visible: z.boolean() });
const headingFields = { title: text(200), smallTitle: text(200).optional(), accent: text(200).optional(), beforeAccent: text(200).optional() };
const sectionHeadingFields = { ...headingFields, accent: text(401).optional(), titleLead: text(200).optional() };
const card = z.object({ id, title: text(200), image, href, html: rich });
const columns = z.number().int().min(1).max(4);
function heroHeading(title: string, smallTitle?: string, accent?: string) {
  if (smallTitle !== undefined || accent !== undefined) {
    return { title, smallTitle: smallTitle ?? "", accent: accent ?? "" };
  }
  const legacy = /^(celebrate the bond of love with)\s+(premium)\s+(rakhis\s+.+)$/i.exec(title);
  return legacy
    ? { smallTitle: legacy[1], accent: legacy[2], title: legacy[3] }
    : { smallTitle: "", accent: "", title };
}

const sectionInput = z.discriminatedUnion("kind", [
  base.extend({
    kind: z.literal("hero"), ...headingFields,
    html: rich, image, mobileImage: image, button: text(80), href,
  }),
  base.extend({
    kind: z.enum(["collections", "features", "cards"]), ...sectionHeadingFields,
    html: rich, columns, items: z.array(card).max(24),
  }),
  base.extend({
    kind: z.literal("assurances"), columns, items: z.array(z.object({ id, image })).max(24),
  }),
  base.extend({
    kind: z.literal("guide"), ...sectionHeadingFields, html: rich, columns,
    items: z.array(z.object({ id, image })).max(12),
  }),
  base.extend({
    kind: z.literal("imageText"), ...sectionHeadingFields, html: rich, image, button: text(80), href,
    eyebrow: text(200), imageFirst: z.boolean(), band: z.boolean(),
  }),
  base.extend({ kind: z.literal("text"), ...sectionHeadingFields, html: rich }),
]);

const collectionSubtitle = "Find Your Perfect Rakhi";
const featuresSubtitle = "Divine Craftsmanship Meets Environmental Consciousness";

function legacySmallTitle(html: string) {
  const nodes = parseDocument(html.trim()).children;
  const text = nodes[0];
  if (nodes.length !== 1 || !text) return "";
  if (text.type !== ElementType.Text &&
    (text.type !== ElementType.Tag || text.name !== "p" || !text.children.every((child) => child.type === ElementType.Text))) return "";
  const value = DomUtils.textContent(text).trim();
  return value.length <= 200 && !/[\r\n]/.test(value) ? value : "";
}

function normalizeHeading(entry: z.input<typeof sectionInput>, moveLegacySubtitle = false) {
  if (entry.kind === "assurances") return entry;
  if (entry.kind === "hero") return { ...entry, ...heroHeading(entry.title, entry.smallTitle, entry.accent) };

  const { title, smallTitle, accent, titleLead, html, ...section } = entry;
  if (entry.beforeAccent !== undefined) {
    return { ...section, title, smallTitle: smallTitle ?? "", accent: accent ?? "", html };
  }
  // Collection and feature subtitles used to be saved in the section text field.
  const subtitle = moveLegacySubtitle && !smallTitle && (entry.kind === "collections" || entry.kind === "features") ? legacySmallTitle(html) : "";
  const content = { ...section, smallTitle: smallTitle || subtitle, html: subtitle ? "" : html };
  if (smallTitle === undefined && accent === undefined && titleLead === undefined) {
    if (entry.kind === "collections" && title === "Featured Collection") {
      return { ...content, title: "Collection", accent: "Featured" };
    }
    if (entry.kind === "features" && title.toLowerCase() === "why choose utsav vibes") {
      return { ...content, title: "Vibes", accent: "Why Choose Utsav" };
    }
  }
  // Fold a previously saved black prefix into the accent so the heading opens in orange.
  const opening = [titleLead, accent].filter(Boolean).join(" ");
  if (opening) return { ...content, title, accent: opening };

  const [firstWord, ...rest] = title.trim().split(/\s+/);
  return { ...content, title: rest.join(" "), accent: firstWord };
}

const section = sectionInput.transform((entry) => normalizeHeading(entry, !("smallTitle" in entry)));

const settingsInput = z.object({
  revision: z.uuid().nullable(),
  sections: z.array(section).max(20),
}).superRefine(({ sections }, ctx) => {
  const unique = (items: { id: string }[]) => new Set(items.map(({ id }) => id)).size === items.length;
  if (!unique(sections)) ctx.addIssue({ code: "custom", path: ["sections"], message: "Section IDs must be unique" });
  sections.forEach((entry, index) => {
    if (entry.kind !== "assurances") {
      if (!entry.title && !entry.accent && !entry.beforeAccent) ctx.addIssue({ code: "custom", path: ["sections", index, "title"], message: "Enter a main title or a colored title" });
      if (entry.accent.length > 401) ctx.addIssue({ code: "custom", path: ["sections", index, "accent"], message: "Keep the orange opening under 402 characters" });
    }
    if ("items" in entry && !unique(entry.items)) {
      ctx.addIssue({ code: "custom", path: ["sections", index, "items"], message: "Item IDs must be unique" });
    }
  });
  if (Buffer.byteLength(JSON.stringify({ revision: "00000000-0000-4000-8000-000000000000", sections }), "utf8") > 65_535) {
    ctx.addIssue({ code: "custom", path: ["sections"], message: "The page has too much formatted content. Shorten the copy or remove unused items." });
  }
});

type FestivalSettings = z.infer<typeof settingsInput>;
export type FestivalSectionInput = z.input<typeof sectionInput>;
type Section = z.infer<typeof section>;
const art = "/theme/rakhi/";
const shop = "/collections/all-rakhi";
const picture = (src = "", alt = "", width?: number, height?: number) => ({ src, alt, width, height });
const defaultHero = picture(art + "hero.webp", "Designer rakhis displayed on peach stands for Raksha Bandhan", 1920, 934);
const legacyIntro = "Handcrafted designer rakhis for Ontario, Toronto and beyond. Browse all rakhis, couple rakhis (Bhai and Bhabhi) and brother rakhis.";
const legacyFeatures = "Divine craftsmanship meets environmental consciousness: authentic Indian designs, premium quality materials, hand made, and a traditional festival experience.";

function legacySections(html: string, count = 3) {
  const headings = parseDocument(html, { withStartIndices: true, withEndIndices: true }).children
    .filter((node) => node.type === ElementType.Tag && /^h[1-6]$/.test(node.name));
  if (headings.length !== count || html.slice(0, headings[0].startIndex!).trim()) return null;
  return headings.map((heading, index) => ({
    title: DomUtils.textContent(heading).trim(),
    html: html.slice(heading.endIndex! + 1, headings[index + 1]?.startIndex ?? html.length).trim(),
  }));
}

const asText = (html: string) => DomUtils.textContent(parseDocument(html)).replace(/\s+/g, " ").trim();
const visible = (id: string, title: string) => ({ id, title, visible: true });
const withImage = (id: string, title: string, picture: z.infer<typeof image>, href = "") => ({ id, title, image: picture, href, html: "" });
function rakhiSections(content: string, pageTitle: string): FestivalSectionInput[] {
  const parsed = content ? legacySections(content) : null;
  const sections: z.input<typeof sectionInput>[] = [];
  if (content && !parsed) {
    sections.push({ ...visible("intro", pageTitle), kind: "text", html: content });
  } else {
    const [hero, reasons] = parsed ?? [];
    sections.push(
      {
        id: "hero", visible: true,
        ...heroHeading(hero?.title || "Celebrate the bond of love with premium rakhis in Canada"),
        kind: "hero", image: defaultHero,
        mobileImage: picture(art + "hero-mobile.webp", defaultHero.alt, 800, 549),
        html: hero && asText(hero.html) !== legacyIntro ? hero.html : "<p>Handcrafted designer rakhis delivered across Ontario, Toronto &amp; Vancouver</p>",
        button: "Shop Now", href: shop,
      },
      {
        ...visible("featured", "Featured Collection"), kind: "collections",
        html: `<p>${collectionSubtitle}</p>`, columns: 2,
        items: [
          withImage("all", "All Rakhi", picture(art + "all-rakhi.webp", "Red and gold handcrafted rakhis", 720, 720), shop),
          withImage("couple", "Couple Rakhi", picture(art + "couple-rakhi.webp", "Coordinating Bhaiya-Bhabhi rakhi sets", 720, 720), shop + "?tag=couple+rakhi"),
          withImage("brother", "Brother Rakhi", picture(art + "brother-rakhi.webp", "Rakhis with red, green and gold threads", 720, 720), shop + "?tag=brother+rakhi"),
          withImage("kids", "Kids Rakhi", picture(art + "kids-rakhi.webp", "Kids' rakhis featuring Krishna and Ganesha", 444, 445), shop + "?tag=kids+rakhi"),
        ],
      },
      {
        ...visible("why-choose", reasons?.title || "Why Choose Utsav Vibes"), kind: "features", columns: 4,
        html: reasons && asText(reasons.html) !== legacyFeatures ? reasons.html : `<p>${featuresSubtitle}</p>`,
        items: [
          withImage("threads", "Authentic Indian Designs", picture(art + "threads.webp", "", 94, 94)),
          withImage("premium", "Premium Quality Materials", picture(art + "premium.webp", "", 94, 94)),
          withImage("handmade", "Hand Made", picture("/theme/hand-mad.webp", "", 94, 94)),
          withImage("festival", "Traditional Festival Experience", picture(art + "festival.webp", "", 94, 94)),
        ],
      },
    );
  }
  return sections;
}

const assurances: FestivalSectionInput = {
    ...visible("assurances", "Shopping assurances"), kind: "assurances", columns: 4,
    items: [
      ["secure-payment", "Secure payment gateway"],
      ["quality-guaranteed", "Quality guaranteed"],
      ["authentic-products", "Authentic products"],
      ["safe-packaging", "Safe packaging"],
    ].map(([id, alt]) => ({ id, image: picture("/theme/ganesha/" + id + ".webp", alt, 316, 368) })),
};

const settingKeys = { rakhi: "rakhiPage", "eco-friendly-ganesha": "ganeshaPage", about: "aboutPage" };
export const festivalPageHandles = ["rakhi", "eco-friendly-ganesha", "about"] as const;
export type FestivalPageHandle = typeof festivalPageHandles[number];

export function festivalPageInput(handle: FestivalPageHandle) {
  const pageOnly = { guide: "eco-friendly-ganesha", collections: "rakhi", imageText: "about" } as const;
  return settingsInput.refine(({ sections }) => sections.every(({ kind }) => {
    if (kind === "assurances") return handle !== "about";
    if (kind === "guide" || kind === "collections" || kind === "imageText") return pageOnly[kind] === handle;
    return true;
  }), {
    path: ["sections"], message: "This section type is unavailable for this page",
  });
}

function defaults(handle: FestivalPageHandle, content: string, pageTitle: string) {
  const intro: FestivalSectionInput[] = [{ ...visible("intro", pageTitle), kind: "text", html: content }];
  const legacy = handle === "rakhi" ? null : legacySections(content, handle === "about" ? 5 : 3);
  const sections = handle === "rakhi"
    ? rakhiSections(content, pageTitle)
    : legacy ? (handle === "about" ? aboutSections(legacy) : ganeshaSections(legacy)) : intro;
  if (handle !== "about") sections.push(assurances);
  return sections.map((entry) => normalizeHeading(entry, handle === "rakhi"));
}

// Convert previously saved page-local sections to the current editor shape.
function readStored(value: string | undefined): FestivalSettings | null {
  type StoredSection = z.input<typeof section> | { kind: "faq" } | { kind: "testimonials" };
  const saved = parseJson<{ revision: string | null; sections: StoredSection[]; headingLayout?: "small-title-first" } | null>(value ?? "", null);
  if (!saved) return null;
  const sections = saved.sections.flatMap<Section>((section) => {
    if (section.kind === "faq" || section.kind === "testimonials" || (section.kind === "text" && section.id === "reviews")) return [];
    if (section.kind === "assurances") {
      const { kind, id, title, visible, columns, items } = section;
      return [{ kind, id, title, visible, columns, items: items.map(({ id, image }) => ({ id, image })) }];
    }
    return [normalizeHeading(section, saved.headingLayout !== "small-title-first")];
  });
  return { revision: saved.revision, sections };
}

export async function loadFestivalPage(handle: FestivalPageHandle, publicOnly = false): Promise<FestivalSettings | null> {
  const [row, page] = await Promise.all([
    prisma.setting.findUnique({ where: { key: settingKeys[handle] } }),
    prisma.page.findUnique({ where: { handle }, select: { content: true, title: true, visible: true } }),
  ]);
  if (publicOnly && !page?.visible) return null;
  const title = page?.title ?? ({ rakhi: "Rakhi", "eco-friendly-ganesha": "Eco Friendly Ganesha", about: "About Us" })[handle];
  return readStored(row?.value) ?? { revision: null, sections: defaults(handle, page?.content ?? "", title) };
}

export async function saveFestivalPage(handle: FestivalPageHandle, input: FestivalSettings) {
  const key = settingKeys[handle];
  const current = await prisma.setting.findUnique({ where: { key } });
  if ((readStored(current?.value)?.revision ?? null) !== input.revision) return null;
  const saved = { ...input, revision: randomUUID() };
  const value = JSON.stringify({ ...saved, headingLayout: "small-title-first" });
  const { count } = current
    ? await prisma.setting.updateMany({ where: { key, value: current.value }, data: { value } })
    : await prisma.setting.createMany({ data: { key, value }, skipDuplicates: true });
  return count ? saved : null;
}

export async function publicFestivalPage(handle: FestivalPageHandle) {
  const page = await loadFestivalPage(handle, true);
  if (!page) return null;
  const sections = await Promise.all(page.sections.filter(({ visible }) => visible).map(async (entry) => {
    if (!("html" in entry) || !entry.html) return entry;
    const { html, testimonialEmbeds } = await expandTestimonialShortcodes(await expandFaqShortcodes(entry.html));
    return { ...entry, html, testimonialEmbeds };
  }));
  return { sections };
}
