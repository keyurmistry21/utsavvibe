import { findShortcodePlacements } from "./contentShortcodes.js";
import { prisma } from "./db.js";
import { faqInput, getFaqGroup, HOME_FAQ_ID } from "./faq.js";
import { festivalPageHandles, loadFestivalPage } from "./festivalPages.js";
import { htmlToText } from "./html.js";
import { POLICIES } from "./routes/policies.js";

export const searchGroupNames = ["Products", "Categories / Collections", "Pages", "FAQs", "Others"] as const;
export type SearchHit = { title: string; href: string };
type SearchEntry = SearchHit & { keywords?: string; text?: string };
type SearchGroup = { name: typeof searchGroupNames[number]; results: SearchHit[] };

const normalize = (value: string) => value.normalize("NFKD").toLowerCase()
  .replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function searchScorer(query: string) {
  const phrase = normalize(query);
  const words = phrase ? [...new Set(phrase.split(" "))] : [];
  const match = (word: string, field: string) => {
    if ((" " + field + " ").includes(" " + word + " ")) return 4;
    if ((" " + field).includes(" " + word)) return 2;
    return word.length > 2 && field.includes(word) ? 1 : 0;
  };
  return (title: string, keywords = "", text = "") => {
    if (!words.length) return 0;
    const heading = normalize(title);
    const terms = normalize(keywords);
    const body = normalize(text);
    let score = 0;
    for (const word of words) {
      const strength = Math.max(match(word, heading) * 8, match(word, terms) * 3, match(word, body));
      if (!strength) return 0;
      score += strength;
    }
    if (heading === phrase) score += 100;
    else if ((" " + heading + " ").includes(" " + phrase + " ")) score += 40;
    else if (terms === phrase) score += 30;
    return score;
  };
}

const questionHeadings = (html: string) => [...html.matchAll(/<h([234])>([\s\S]*?)<\/h\1>/gi)];
function staticQuestions(html: string) {
  const headings = questionHeadings(html);
  return headings.flatMap((heading, index) => {
    const title = htmlToText(heading[2]);
    if (!title.endsWith("?")) return [];
    const id = "faq-question-" + (index + 1);
    const text = htmlToText(html.slice(heading.index + heading[0].length, headings[index + 1]?.index));
    return [{ title, id, text, offset: heading.index }];
  });
}

export function linkStaticFaqQuestions(html: string) {
  const questions = staticQuestions(html);
  const anchors = new Map(questions.map(({ offset, id }) => [offset, id]));
  return html.replace(/<h([234])>([\s\S]*?)<\/h\1>/gi, (heading, level, content, offset) => {
    const id = anchors.get(offset);
    return id ? '<h' + level + ' id="' + id + '">' + content + '</h' + level + '>' : heading;
  });
}

// The festival pages also render these public FAQ groups beneath their editable sections.
export const festivalFaqIds: Partial<Record<typeof festivalPageHandles[number], string>> = {
  rakhi: "cmx8yzpk1000rtet8h27srtni",
  "eco-friendly-ganesha": "cmx8wgxqy000ptedkdgr7nml9",
};

export async function searchContent(
  market: string,
  score: ReturnType<typeof searchScorer>,
  products: { href: string; html: string }[],
  limit?: number,
): Promise<SearchGroup[]> {
  const [collections, pages, posts, policies, festivals] = await Promise.all([
    prisma.collection.findMany({ where: { visible: true }, select: { handle: true, title: true, seoTitle: true, seoDescription: true, description: true } }),
    prisma.page.findMany({ where: { visible: true }, select: { handle: true, title: true, seoTitle: true, seoDescription: true, content: true } }),
    prisma.blogPost.findMany({ where: { published: true, publishedAt: { lte: new Date() } }, select: { handle: true, title: true, excerpt: true, tags: true, content: true } }),
    prisma.policy.findMany({ select: { key: true, content: true } }),
    Promise.all(festivalPageHandles.map(async (handle) => [handle, await loadFestivalPage(handle, true)] as const)),
  ]);
  const prefix = "/" + market;
  const hrefFor = (kind: string, handle: string) => prefix + "/" + kind + "/" + encodeURIComponent(handle);
  const hosts = new Map<string, string>([[HOME_FAQ_ID, prefix]]);
  const addFaqHosts = (html: string, href: string) => {
    for (const { id } of findShortcodePlacements(html, "faq", "home|c[a-z0-9]{24}")) {
      if (!hosts.has(id)) hosts.set(id, href);
    }
  };

  const collectionEntries = collections.map((collection) => {
    const href = hrefFor("collections", collection.handle);
    addFaqHosts(collection.description, href);
    return {
      title: collection.title, href, keywords: [collection.handle, collection.seoTitle].join(" "),
      text: [collection.seoDescription, htmlToText(collection.description)].join(" "),
    };
  });

  const festivalByHandle = new Map<string, (typeof festivals)[number][1]>(festivals);
  const pageEntries = pages.map((page) => {
    const href = hrefFor("pages", page.handle);
    const festival = festivalByHandle.get(page.handle);
    const sections = festival?.sections.filter((section) => section.visible);
    const blocks = sections ? sections.flatMap((section) => [
      section.title,
      ...("smallTitle" in section ? [section.smallTitle, section.accent, section.beforeAccent ?? ""] : []),
      ...("html" in section ? [section.html] : []),
      ...("items" in section ? section.items.flatMap((item) => "html" in item ? [item.title, item.html] : []) : []),
    ]) : [page.content];
    const fixedFaqId = festival && festivalFaqIds[page.handle as keyof typeof festivalFaqIds];
    if (fixedFaqId) hosts.set(fixedFaqId, href);
    if (page.handle !== "contact") {
      const faqBlocks = sections ? sections.flatMap((section) => "html" in section ? [section.html] : []) : blocks;
      for (const block of faqBlocks) addFaqHosts(block, href);
    }
    return {
      title: page.title, href, keywords: [page.handle, page.seoTitle].join(" "),
      text: [page.seoDescription, ...blocks.map(htmlToText)].join(" "),
    };
  });

  const otherEntries: SearchEntry[] = [
    { title: "Customer celebrations", href: prefix + "/celebrations", keywords: "celebration gallery community customer photos" },
    { title: "Track your order", href: prefix + "/track-order", keywords: "track order tracking status delivery shipment" },
    ...posts.map((post) => {
      const href = hrefFor("blog", post.handle);
      addFaqHosts(post.content, href);
      return { title: post.title, href, keywords: [post.handle, post.tags].join(" "), text: [post.excerpt, htmlToText(post.content)].join(" ") };
    }),
    ...POLICIES.flatMap(({ key, title }) => {
      const content = policies.find((policy) => policy.key === key)?.content;
      const text = content ? htmlToText(content) : "";
      if (!content || !text) return [];
      const href = hrefFor("policies", key);
      addFaqHosts(content, href);
      return [{ title, href, text }];
    }),
  ];
  for (const { href, html } of products) addFaqHosts(html, href);

  const faqPage = pages.find(({ handle }) => handle === "faq");
  const staticFaqs = faqPage ? staticQuestions(faqPage.content).map(({ title, id, text }) => ({
    title, href: hrefFor("pages", "faq") + "#" + id, text,
  })) : [];
  const [homeFaq, groups] = await Promise.all([
    getFaqGroup(HOME_FAQ_ID),
    prisma.faqGroup.findMany({ where: { id: { in: [...hosts.keys()].filter((id) => id !== HOME_FAQ_ID) } } }),
  ]);
  const faqEntries = [...staticFaqs, ...[homeFaq, ...groups].flatMap((group) => {
    if (!group) return [];
    const parsed = faqInput.safeParse(group);
    const href = hosts.get(group.id);
    return parsed.success && href ? parsed.data.items.map(({ q, a, format }, index) => ({
      title: q, href: href + "#faq-" + group.id + "-" + (index + 1), text: format === "html" ? htmlToText(a) : a,
    })) : [];
  })];
  const grouped: [SearchGroup["name"], SearchEntry[]][] = [
    ["Categories / Collections", collectionEntries], ["Pages", pageEntries], ["FAQs", faqEntries], ["Others", otherEntries],
  ];
  return grouped.flatMap(([name, entries]) => {
    const ranked = entries
      .map((entry) => ({ ...entry, score: score(entry.title, entry.keywords, entry.text) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title) || a.href.localeCompare(b.href));
    const unique = [...new Map(ranked.map((entry) => [entry.href, { title: entry.title, href: entry.href }])).values()];
    const results = limit === undefined ? unique : unique.slice(0, limit);
    return results.length ? [{ name, results }] : [];
  });
}
