import { findShortcodePlacements } from "./contentShortcodes.js";
import { z } from "zod";
import { prisma } from "./db.js";
import { escapeHtml, htmlToText, sanitizeRichText } from "./html.js";

export const HOME_FAQ_ID = "home";
// An empty row prevents the built-in homepage FAQ from reappearing after deletion.
const deletedHomeFaq = { name: "", items: [] };
export const faqId = z.string().regex(/^(?:home|c[a-z0-9]{24})$/);
const groupNameLimit = 190;
const answerSize = 12_000;
const answerSizeError = "Keep each answer under 12,000 characters, including formatting";
export const faqInput = z.object({
  name: z.string().trim().min(1, "Enter a group name").max(groupNameLimit),
  items: z.array(z.object({
    q: z.string().trim().min(1, "Enter a question").max(300),
    a: z.string().trim().min(1, "Enter an answer").max(answerSize, answerSizeError),
    format: z.literal("html").optional(),
  }).transform((item, ctx) => {
    // Answers saved before rich text was introduced are still literal text.
    if (item.format !== "html") return item;
    const html = sanitizeRichText(item.a);
    if (!htmlToText(html)) {
      ctx.addIssue({ code: "custom", path: ["a"], message: "Enter an answer" });
      return z.NEVER;
    }
    const a = /<[a-z]/i.test(html) ? html : "<p>" + html + "</p>";
    if (a.length > answerSize) {
      ctx.addIssue({ code: "custom", path: ["a"], message: answerSizeError });
      return z.NEVER;
    }
    return { ...item, a };
  })).min(1, "Add at least one question").max(100),
});

type GroupContent = z.infer<typeof faqInput>;
const homeFaq: GroupContent & { id: string } = {
  id: HOME_FAQ_ID,
  name: "Frequently Asked Questions",
  items: [
    { q: "Where is your pickup location?", a: "Pickup is available at 1985 Kipling Ave Etobicoke, Ontario M9W 4J4 (appointment only). You can book a time to view and pick up your order during the season." },
    { q: "Do you deliver to other cities in Ontario (or outside Ontario)?", a: "We primarily offer pickup in Etobicoke. For 50+ item bulk orders we can arrange delivery across Canada. Contact us to confirm." },
    { q: "What sizes do you offer for Ganesh idols (murtis)?", a: "We offer 10”, 12”, 15”, 18” & 24” sizes. Designs and availability vary by size." },
    { q: "Do you provide shipping?", a: "Shipping depends on your market and order size. Rates and free-shipping thresholds are shown in your cart before you pay." },
    { q: "When should I place my pre-booking?", a: "As early as possible. Most designs are single pieces and sell out before Ganesh Chaturthi." },
    { q: "What materials are your Ganesh idols made from?", a: "Eco-friendly clay with biodegradable finishing, made for a respectful visarjan at home." },
    { q: "Can I see the idols before purchasing?", a: "Yes. Visit us at a pickup location by appointment to view the idols in person." },
  ],
};

export const faqSummary = ({ id, name }: { id: string; name: string }) => ({
  id, name, shortcode: "[faq:" + id + "]",
});

export async function getFaqGroup(id: string) {
  const row = await prisma.faqGroup.findUnique({ where: { id } });
  if (id !== HOME_FAQ_ID) return row;
  return row?.name === deletedHomeFaq.name ? null : row ?? homeFaq;
}

export async function saveHomeFaq(data: GroupContent): Promise<boolean> {
  const where = { id: HOME_FAQ_ID, name: { not: deletedHomeFaq.name } };
  const updated = await prisma.faqGroup.updateMany({ where, data });
  if (updated.count) return true;

  const created = await prisma.faqGroup.createMany({ data: { id: HOME_FAQ_ID, ...data }, skipDuplicates: true });
  if (created.count) return true;

  // An intervening save may have created the row. A stale editor cannot revive a deleted group.
  const retried = await prisma.faqGroup.updateMany({ where, data });
  return retried.count > 0;
}

export async function deleteFaqGroup(id: string) {
  if (id === HOME_FAQ_ID) {
    await prisma.faqGroup.upsert({ where: { id }, create: { id, ...deletedHomeFaq }, update: deletedHomeFaq });
    return;
  }
  await prisma.faqGroup.deleteMany({ where: { id } });
}

export async function duplicateFaqGroup(id: string) {
  const group = await getFaqGroup(id);
  if (!group) return null;
  const suffix = " (copy)";
  const name = group.name.slice(0, groupNameLimit - suffix.length).trimEnd() + suffix;
  return prisma.faqGroup.create({ data: faqInput.parse({ name, items: group.items }) });
}

export async function listFaqGroups() {
  const rows = await prisma.faqGroup.findMany({ select: { id: true, name: true, items: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
  return [
    rows.find((row) => row.id === HOME_FAQ_ID) ?? homeFaq,
    ...rows.filter((row) => row.id !== HOME_FAQ_ID),
  ].filter((row) => row.name !== deletedHomeFaq.name).map((row) => ({ ...faqSummary(row), count: Array.isArray(row.items) ? row.items.length : 0 }));
}

function renderFaq({ name, items }: GroupContent, id: string, accordionName?: string): string {
  const nameAttribute = accordionName ? ' name="' + accordionName + '"' : "";
  const entries = items.map(({ q, a, format }, index) => {
    const answer = format === "html"
      ? '<div class="faq-answer">' + a + "</div>"
      : "<p>" + escapeHtml(a).replace(/\r?\n/g, "<br>") + "</p>";
    const open = accordionName && index === 0 ? " open" : "";
    return '<details id="faq-' + id + "-" + (index + 1) + '" class="th-bevel"' + nameAttribute + open + "><summary>" + escapeHtml(q) + "</summary>" + answer + "</details>";
  }).join("");
  const accordion = '<div class="th-faq-list">' + entries + "</div>";
  if (accordionName) {
    const heading = '<h2 class="th-title"><span class="acc">Frequently </span><span>Asked Questions</span></h2>';
    return '<section class="th-faq"><div class="th-faq-in">' + heading + accordion + "</div></section>";
  }
  return '<section class="faq-embed"><h2>' + escapeHtml(name) + "</h2>" + accordion + "</section>";
}

export async function expandFaqShortcodes(html: string, layout: "inline" | "section" = "inline"): Promise<string> {
  const placements = findShortcodePlacements(html, "faq", "home|c[a-z0-9]{24}");
  if (!placements.length) return html;

  const ids = [...new Set(placements.map(({ id }) => id))];
  const groups = await prisma.faqGroup.findMany({ where: { id: { in: ids } } });
  const contentById = new Map<string, GroupContent>();
  if (ids.includes(HOME_FAQ_ID) && !groups.some((group) => group.id === HOME_FAQ_ID)) {
    contentById.set(HOME_FAQ_ID, homeFaq);
  }
  for (const group of groups) {
    const parsed = faqInput.safeParse(group);
    if (parsed.success) contentById.set(group.id, parsed.data);
  }

  const parts: string[] = [];
  let end = 0;
  for (const placement of placements) {
    const group = contentById.get(placement.id);
    const accordionName = layout === "section" ? "faq-page-" + placement.start : undefined;
    parts.push(html.slice(end, placement.start), group ? renderFaq(group, placement.id, accordionName) : "");
    end = placement.end;
  }
  parts.push(html.slice(end));
  return parts.join("");
}
