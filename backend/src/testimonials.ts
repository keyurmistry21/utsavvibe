import { randomUUID } from "node:crypto";
import { z } from "zod";
import { parseJson, prisma } from "./db.js";
import { findShortcodePlacements } from "./contentShortcodes.js";
import { htmlToText, sanitizeRichText } from "./html.js";

const prefix = "testimonialGroup:";
const homepageKey = "testimonialHomepage";
const defaultId = "home";
const groupNameLimit = 120;

const testimonialIdPattern = "home|[a-f0-9-]{36}";
export const testimonialId = z.string().regex(new RegExp("^(?:" + testimonialIdPattern + ")$"));
const quoteTextLimit = 400;
const quoteHtmlLimit = 6000;
export const testimonialGroupInput = z.object({
  name: z.string().trim().min(1, "Enter a group name").max(groupNameLimit),
  heading: z.string().trim().min(1, "Enter a heading").max(120),
  accent: z.string().trim().max(80),
  description: z.string().trim().max(200),
  slidesPerView: z.number().int().min(1).max(3),
  showArrows: z.boolean(),
  showDots: z.boolean(),
  items: z.array(z.object({
    author: z.string().trim().min(1, "Enter the customer name").max(100),
    quote: z.string().trim().min(1, "Enter the testimonial").max(quoteHtmlLimit),
    format: z.literal("html").optional(),
  }).transform((item, ctx) => {
    const quote = item.format === "html" ? sanitizeRichText(item.quote) : item.quote;
    const text = item.format === "html" ? htmlToText(quote).replace(/&nbsp;|&#160;/gi, " ").trim() : quote;
    if (!text || text.length > quoteTextLimit || quote.length > quoteHtmlLimit) {
      ctx.addIssue({
        code: "custom", path: ["quote"],
        message: !text ? "Enter the testimonial" : "Keep each testimonial within 400 text characters and 6,000 characters including formatting",
      });
      return z.NEVER;
    }
    return { ...item, quote };
  })).min(1, "Add at least one testimonial").max(20),
}).refine((group) => Buffer.byteLength(JSON.stringify(group), "utf8") <= 65_535, {
  path: ["items"], message: "Reduce the amount of formatting in this testimonial group",
});

type Content = z.infer<typeof testimonialGroupInput>;
type Group = Content & { id: string };

const defaultGroup: Group = {
  id: defaultId,
  name: "Homepage testimonials",
  heading: "What Our Customers",
  accent: "Say",
  description: "Real stories from our Utsav Vibes family",
  slidesPerView: 3,
  showArrows: true,
  showDots: true,
  items: [
    { quote: "Finally found beautiful Ganesh murtis in Canada! The quality is amazing and the designs are so much better than what I've seen in other stores.", author: "Success Ambaliya" },
    { quote: "I was worried about finding good rakhis for my brother here in Toronto. Utsav Vibes had exactly what I was looking for - traditional yet modern designs. The Bhaiya-Bhabhi set was perfect!", author: "Hemant Patel" },
    { quote: "The decorations transformed our home completely! The torans and diya holders made our festival celebration feel just like back home in India. Great quality and fast service.", author: "Nitin Patel" },
    { quote: "Been ordering from Utsav Vibes for Rakhi and Ganesh Chaturthi festivals. Pearl and her team really understand what we need as Indians living in Canada. The personal touch makes all the difference.", author: "Keyur Mistry" },
  ],
};

const keyFor = (id: string) => prefix + id;
const deleted = "null";

function readGroup(id: string, value: string): Group | null {
  const parsed = testimonialGroupInput.safeParse(parseJson<unknown>(value, null));
  return parsed.success ? { id, ...parsed.data } : null;
}

export async function getTestimonialGroup(id: string): Promise<Group | null> {
  const row = await prisma.setting.findUnique({ where: { key: keyFor(id) } });
  return row ? readGroup(id, row.value) : id === defaultId ? defaultGroup : null;
}

export async function getHomeTestimonials() {
  const selection = await prisma.setting.findUnique({ where: { key: homepageKey } });
  const id = selection?.value ?? defaultId;
  if (!id) return null;
  const group = await getTestimonialGroup(id);
  return group ? publicGroup(group) : null;
}

function publicGroup({ id: _id, name: _name, ...content }: Group) {
  return content;
}

export async function expandTestimonialShortcodes(html: string) {
  const placements = findShortcodePlacements(html, "testimonial", testimonialIdPattern);
  if (!placements.length) return { html };

  const ids = [...new Set(placements.map(({ id }) => id))];
  const rows = await prisma.setting.findMany({ where: { key: { in: ids.map(keyFor) } } });
  const saved = new Map(rows.map((row) => [row.key, row.value]));
  const testimonialEmbeds: Record<string, ReturnType<typeof publicGroup>> = {};

  for (const id of ids) {
    const value = saved.get(keyFor(id));
    const group = value === undefined ? id === defaultId ? defaultGroup : null : readGroup(id, value);
    if (group) testimonialEmbeds[id] = publicGroup(group);
  }

  const parts: string[] = [];
  let end = 0;
  for (const placement of placements) {
    parts.push(html.slice(end, placement.start));
    if (testimonialEmbeds[placement.id]) parts.push('<div data-testimonial-embed="' + placement.id + '"></div>');
    end = placement.end;
  }
  parts.push(html.slice(end));
  return { html: parts.join(""), testimonialEmbeds };
}

export async function listTestimonialGroups() {
  const rows = await prisma.setting.findMany({
    where: { OR: [{ key: { startsWith: prefix } }, { key: homepageKey }] },
  });
  const selected = rows.find((row) => row.key === homepageKey)?.value ?? defaultId;
  const groups = rows.flatMap((row) => {
    if (!row.key.startsWith(prefix)) return [];
    const group = readGroup(row.key.slice(prefix.length), row.value);
    return group ? [{ id: group.id, name: group.name, count: group.items.length }] : [];
  });
  if (!rows.some((row) => row.key === keyFor(defaultId))) {
    groups.push({ id: defaultId, name: defaultGroup.name, count: defaultGroup.items.length });
  }
  groups.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { groups, activeId: groups.some(({ id }) => id === selected) ? selected : null };
}

export async function createTestimonialGroup(content: Content): Promise<Group> {
  const id = randomUUID();
  await prisma.setting.create({ data: { key: keyFor(id), value: JSON.stringify(content) } });
  return { id, ...content };
}

export async function saveTestimonialGroup(id: string, content: Content): Promise<Group | null> {
  const key = keyFor(id);
  const data = { value: JSON.stringify(content) };
  const where = { key, value: { not: deleted } };
  if ((await prisma.setting.updateMany({ where, data })).count) return { id, ...content };
  if (id !== defaultId) return null;

  // A starter group is virtual until its first edit. A deleted starter is never revived by a stale editor.
  const created = await prisma.setting.createMany({ data: { key, ...data }, skipDuplicates: true });
  if (created.count || (await prisma.setting.updateMany({ where, data })).count) return { id, ...content };
  return null;
}

export async function duplicateTestimonialGroup(id: string) {
  const group = await getTestimonialGroup(id);
  if (!group) return null;
  const { id: _id, name, ...content } = group;
  const suffix = " (copy)";
  return createTestimonialGroup(testimonialGroupInput.parse({ ...content, name: name.slice(0, groupNameLimit - suffix.length).trimEnd() + suffix }));
}

export async function deleteTestimonialGroup(id: string) {
  const key = keyFor(id);
  if (id === defaultId) {
    await prisma.setting.createMany({ data: { key, value: deleted }, skipDuplicates: true });
    await prisma.setting.updateMany({ where: { key }, data: { value: deleted } });
  } else {
    await prisma.setting.deleteMany({ where: { key } });
  }
  // Keep the selected ID if its group is removed. The missing group hides the section until another is chosen.
}

export async function selectHomeTestimonialGroup(id: string | null) {
  if (id && !(await getTestimonialGroup(id))) return false;
  const value = id ?? "";
  const where = { key: homepageKey };
  await prisma.setting.createMany({ data: { ...where, value }, skipDuplicates: true });
  await prisma.setting.updateMany({ where, data: { value } });
  return true;
}
