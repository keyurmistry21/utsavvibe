import { Router, raw } from "express";
import { loadProductListingSettings, saveProductListingSettings } from "../productListingSettings.js";
import { loadProductDetailSettings, saveProductDetailSettings } from "../productDetailSettings.js";
import { loadProductFilters, productFiltersInput, saveProductFilters } from "../productFilters.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { festivalPageHandles, festivalPageInput, loadFestivalPage, saveFestivalPage } from "../festivalPages.js";
import { testimonialsRouter } from "./testimonials.js";
import { prisma, parseJson } from "../db.js";
import { processImage } from "../images.js";
import { imageUrls, saveFile } from "../storage.js";
import { htmlToText, normalizeHandle, sanitizeDescription } from "../html.js";
import { deleteFaqGroup, duplicateFaqGroup, faqId, faqInput, faqSummary, getFaqGroup, HOME_FAQ_ID, listFaqGroups, saveHomeFaq } from "../faq.js";

// Admin side of the "Online store" section: content pages, navigation menus, store preferences.
export const onlineStoreRouter = Router();

const bad = (msg: string) => Object.assign(new Error(msg), { status: 400 });

// ---- pages ----
const pageInput = z.object({
  title: z.string().trim().min(1, "title is required").max(200),
  handle: z.string().trim().max(100).optional(),
  content: z.string().max(200_000).default(""),
  visible: z.boolean().default(true),
  seoTitle: z.string().trim().max(200).default(""),
  seoDescription: z.string().trim().max(500).default(""),
});

async function pageHandle(wanted: string, title: string, exceptId?: string) {
  const base = normalizeHandle(wanted || title) || "page";
  for (let n = 1; n < 200; n++) {
    const h = n === 1 ? base : `${base}-${n}`;
    const hit = await prisma.page.findUnique({ where: { handle: h }, select: { id: true } });
    if (!hit || hit.id === exceptId) return h;
  }
  return `${base}-${Date.now().toString(36)}`;
}

onlineStoreRouter.get("/pages", async (req, res) => {
  const q = String(req.query.q ?? "").trim();
  const pages = await prisma.page.findMany({
    where: q ? { OR: [{ title: { contains: q } }, { handle: { contains: q } }] } : {},
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true, handle: true, visible: true, updatedAt: true, content: true },
  });
  res.json(pages.map(({ content, ...p }) => ({ ...p, excerpt: htmlToText(content).slice(0, 140) })));
});

onlineStoreRouter.get("/pages/:id", async (req, res) => {
  const p = await prisma.page.findUnique({ where: { id: req.params.id } });
  if (!p) return void res.status(404).json({ error: "page not found" });
  res.json(p);
});

onlineStoreRouter.post("/pages", async (req, res) => {
  const d = pageInput.parse(req.body);
  // an explicitly typed handle that is taken is an error; a generated one just gets -2
  if (d.handle && (await prisma.page.findUnique({ where: { handle: normalizeHandle(d.handle) } }))) throw bad(`The URL handle "${normalizeHandle(d.handle)}" is already used by another page`);
  const p = await prisma.page.create({ data: { ...d, handle: await pageHandle(d.handle ?? "", d.title), content: sanitizeDescription(d.content) } });
  res.status(201).json(p);
});

onlineStoreRouter.put("/pages/:id", async (req, res) => {
  const d = pageInput.parse(req.body);
  const cur = await prisma.page.findUnique({ where: { id: req.params.id } });
  if (!cur) return void res.status(404).json({ error: "page not found" });
  const handle = normalizeHandle(d.handle || d.title) || cur.handle;
  const clash = await prisma.page.findUnique({ where: { handle } });
  if (clash && clash.id !== cur.id) throw bad(`The URL handle "${handle}" is already used by another page`);
  res.json(await prisma.page.update({ where: { id: cur.id }, data: { ...d, handle, content: sanitizeDescription(d.content) } }));
});

onlineStoreRouter.delete("/pages/:id", async (req, res) => {
  await prisma.page.deleteMany({ where: { id: req.params.id } });
  res.json({ ok: true });
});

onlineStoreRouter.post("/pages/bulk", async (req, res) => {
  const d = z.object({ ids: z.array(z.string()).min(1).max(200), action: z.enum(["show", "hide", "delete"]) }).parse(req.body);
  if (d.action === "delete") await prisma.page.deleteMany({ where: { id: { in: d.ids } } });
  else await prisma.page.updateMany({ where: { id: { in: d.ids } }, data: { visible: d.action === "show" } });
  res.json({ ok: true });
});

onlineStoreRouter.use("/sections/customer-testimonial", testimonialsRouter);

// FAQ groups share the Online Store permissions used for content pages.
onlineStoreRouter.get("/sections/faq", async (_req, res) => res.json(await listFaqGroups()));

onlineStoreRouter.get("/sections/faq/:id", async (req, res) => {
  const group = await getFaqGroup(faqId.parse(req.params.id));
  if (!group) return void res.status(404).json({ error: "FAQ group not found" });
  res.json({ ...faqSummary(group), items: group.items });
});

onlineStoreRouter.post("/sections/faq", async (req, res) => {
  const group = await prisma.faqGroup.create({ data: faqInput.parse(req.body) });
  res.status(201).json({ ...faqSummary(group), items: group.items });
});

onlineStoreRouter.put("/sections/faq/:id", async (req, res) => {
  const id = faqId.parse(req.params.id);
  const data = faqInput.parse(req.body);
  const saved = id === HOME_FAQ_ID
    ? await saveHomeFaq(data)
    : (await prisma.faqGroup.updateMany({ where: { id }, data })).count > 0;
  if (!saved) return void res.status(404).json({ error: "FAQ group not found" });
  res.json({ ...faqSummary({ id, name: data.name }), items: data.items });
});

onlineStoreRouter.post("/sections/faq/:id/duplicate", async (req, res) => {
  const group = await duplicateFaqGroup(faqId.parse(req.params.id));
  if (!group) return void res.status(404).json({ error: "FAQ group not found" });
  res.status(201).json({ ...faqSummary(group), items: group.items });
});

onlineStoreRouter.delete("/sections/faq/:id", async (req, res) => {
  await deleteFaqGroup(faqId.parse(req.params.id));
  res.json({ ok: true });
});

// ---- navigation + preferences (one JSON blob in Setting) ----
// url: "/pages/about" style paths are relative to the market the customer is browsing; https:// links are used as typed.
const linkUrl = z.string().trim().max(500).refine((u) => /^\/[^\s]*$/.test(u) || /^https?:\/\/[^\s]+$/.test(u) || /^mailto:[^\s@]+@[^\s@]+$/.test(u), "Use a path like /pages/about, or a full https:// link");
const link = z.object({ label: z.string().trim().min(1, "Every link needs a label").max(60), url: linkUrl });
// one level of sub-links: shown as a drop-down (mega menu) under the item
const menu = z.array(link.extend({ children: z.array(link).max(20).optional() })).max(20);
const logoUrl = z.string().refine((url) => !url || /^\/uploads\/logo-[a-f0-9-]{36}\.webp$/.test(url), "Upload a storefront logo image").default("");
// "Sold" mark drawn over a product photo when every variant is sold out. A built-in style, or the store's own uploaded image.
export const SOLD_STYLES = ["tag", "ribbon", "stamp", "circle", "banner", "fade", "corner", "diagonal", "topbar", "ticket", "crossout", "flag", "frame", "glass", "sticker", "starburst", "dot", "outline", "custom"] as const;
const soldBadge = z.object({
  style: z.enum(SOLD_STYLES).default("tag"),
  label: z.string().trim().max(24).default("Sold out"),
  imageUrl: logoUrl,
  position: z.enum(["tl", "tr", "bl", "br", "c"]).default("tl"),
  size: z.enum(["small", "medium", "large"]).default("medium"),
  color: z.string().refine((c) => !c || /^#[0-9a-fA-F]{6}$/.test(c), "Pick a colour").default(""), // "" = the design's own colour
  photo: z.enum(["none", "fade", "gray", "blur"]).default("none"), // what happens to the photo behind the badge
}).default({ style: "tag", label: "Sold out", imageUrl: "", position: "tl", size: "medium", color: "", photo: "none" });
// Home page content edited from the admin (empty list = the built-in default). Images are uploaded files or the theme's own; links are store paths like /collections/x (the market is added on the storefront) or https addresses.
const homeImg = z.string().trim().max(300).refine((u) => !u || /^\/(uploads|theme)\/[\w.\-]+$/.test(u), "Upload an image").default("");
const homeHref = z.string().trim().max(300).refine((u) => !u || /^\/[^\s]*$/.test(u) || /^https:\/\/[^\s]+$/.test(u), "Use a path like /collections/ganesha or an https address").default("");
const homeSlide = z.object({
  image: homeImg, alt: z.string().trim().max(160).default(""), sub: z.string().trim().max(120).default(""),
  title1: z.string().trim().max(80).default(""), title2: z.string().trim().max(80).default(""),
  text: z.string().trim().max(500).default(""), button: z.string().trim().max(40).default(""), href: homeHref,
});
const homeShowcase = z.object({
  small: z.string().trim().max(40).default(""), title1: z.string().trim().max(60).default(""), title2: z.string().trim().max(60).default(""),
  text: z.string().trim().max(600).default(""), button: z.string().trim().max(40).default(""), href: homeHref,
  reverse: z.boolean().default(false), tint: z.boolean().default(false),
  images: z.array(z.object({ image: homeImg, href: homeHref })).max(3).default([]), // each picture can link to its own product
});
const home = z.object({ slides: z.array(homeSlide).max(10).default([]), showcases: z.array(homeShowcase).max(8).default([]) }).default({ slides: [], showcases: [] });
const socialUrl = z.string().trim().max(500).refine(
  (url) => !url || (/^https:\/\/\S+$/i.test(url) && URL.canParse(url)),
  "Enter a full HTTPS address",
);
const richAddress = z.string().trim().max(12_000).transform(sanitizeDescription)
  .refine((html) => htmlToText(html).length > 0, "Enter an address")
  .refine((html) => htmlToText(html).length <= 400, "Keep the address under 400 characters");
const footerContent = z.object({
  html: z.string().max(12_000).transform((input) => {
    const html = sanitizeDescription(input);
    return htmlToText(html) || /<(?:img|iframe|hr)\b/i.test(html) ? html : "";
  }).default(
    "<p>Creating festive vibes reminiscent of India. Bringing authentic Indian festival celebrations to Canada &amp; USA.</p>" +
    "<p>From premium eco-friendly Ganesh murtis to designer rakhis and beautiful decorations, we help you create those special festive moments that feel just like home.</p>",
  ),
  instagramUrl: socialUrl.default("https://www.instagram.com/theutsavvibe/"),
  whatsappUrl: socialUrl.default("https://wa.me/c/14169046555"),
  addressFormat: z.literal("html").default("html"),
  addresses: z.array(richAddress).prefault([
    "1985 Kipling Ave, Etobicoke, ON M9W 4J4, Canada",
    "1939 Oak Tree Rd, Edison, NJ 08820, USA",
    "298 Creekstone Hl SW, Calgary, AB T2X 5G4, Canada",
  ]),
  email: z.string().trim().max(254).pipe(z.union([z.literal(""), z.email()])).default("utsavvibe@gmail.com"),
  phone: z.string().trim().max(45).refine((value) => {
    const digits = value.replace(/\D/g, "");
    return !value || (/^[\d\s()+.-]+$/.test(value) && digits.length >= 8 && digits.length <= 15);
  }, "Enter a valid phone number (8 to 15 digits)").default("416-904-6555"),
}).prefault({});

export const prefs = z.object({
  soldBadge,
  home,
  favicon: logoUrl,
  headerLogo: logoUrl,
  footerLogo: logoUrl,
  storeName: z.string().trim().min(1, "Enter a store name").max(60).default("UtsavVibe"),
  announcement: z.string().trim().max(200).default(""),
  tagline: z.string().trim().max(160).default("Festive & devotional gifts for every celebration."),
  metaTitle: z.string().trim().max(70).default(""),
  metaDescription: z.string().trim().max(320).default(""),
  // public https address of the store, used inside QR codes so phones can open them (empty = the address you are browsing)
  publicUrl: z.string().trim().max(200).refine((u) => !u || /^https?:\/\/[^\s/]+(:\d+)?$/.test(u.replace(/\/$/, "")), "Use a full address like https://utsavvibe.com").default(""),
  headerMenu: menu.default([{ label: "Shop", url: "/" }]),
  footerMenu: menu.default([]),
  footerContent,
  // announcement pop-up shown once per visitor (until the text changes)
  popup: z.object({
    showMessage: z.boolean().optional(),
    openingTitle: z.string().trim().max(120).optional(),
    byMarket: z.boolean().optional(),
    openings: z.record(z.string(), z.object({
      local: z.union([z.literal(""), z.iso.datetime({ local: true, precision: -1 })]),
      zone: z.string().min(1).max(80).refine(zone => {
        try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; } catch { return false; }
      }),
    })).optional(),
    opensAt: z.string().datetime().optional(), enabled: z.boolean().default(false), title: z.string().trim().max(120).default(""), text: z.string().trim().max(1000).default("") }).default({ enabled: false, title: "", text: "" }),
});
export type Prefs = z.infer<typeof prefs>;

export async function loadPrefs(): Promise<Prefs> {
  const row = await prisma.setting.findUnique({ where: { key: "onlineStore" } });
  return prefs.parse(parseJson(row?.value ?? "{}", {}));
}

onlineStoreRouter.post("/preferences/logos", raw({ type: "application/octet-stream", limit: "5mb" }), async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw bad("Choose a logo image to upload");
  const { full } = await processImage(req.body);
  const id = `logo-${randomUUID()}`;
  await saveFile(`${id}.webp`, full);
  res.status(201).json({ url: imageUrls(id).url });
});

for (const handle of festivalPageHandles) {
  const path = "/pages/" + handle + "/sections";
  const input = festivalPageInput(handle);
  onlineStoreRouter.get(path, async (_req, res) => res.json(await loadFestivalPage(handle)));
  onlineStoreRouter.put(path, async (req, res) => {
    const saved = await saveFestivalPage(handle, input.parse(req.body));
    if (!saved) return void res.status(409).json({ error: "This page changed in another session. Reload the editor to see the latest version." });
    res.json(saved);
  });
}

onlineStoreRouter.get("/preferences/product-listing", async (_req, res) => res.json(await loadProductListingSettings()));
onlineStoreRouter.put("/preferences/product-listing", async (req, res) => res.json(await saveProductListingSettings(req.body)));

onlineStoreRouter.get("/preferences/product-detail", async (_req, res) => res.json(await loadProductDetailSettings()));
onlineStoreRouter.put("/preferences/product-detail", async (req, res) => res.json(await saveProductDetailSettings(req.body)));

onlineStoreRouter.get("/preferences/product-filters", async (_req, res) => res.json(await loadProductFilters()));
onlineStoreRouter.put("/preferences/product-filters", async (req, res) => {
  res.json(await saveProductFilters(productFiltersInput.parse(req.body)));
});

onlineStoreRouter.get("/preferences", async (_req, res) => res.json(await loadPrefs()));
onlineStoreRouter.put("/preferences", async (req, res) => {
  const v = prefs.parse(req.body);
  await prisma.setting.upsert({ where: { key: "onlineStore" }, create: { key: "onlineStore", value: JSON.stringify(v) }, update: { value: JSON.stringify(v) } });
  res.json(v);
});
