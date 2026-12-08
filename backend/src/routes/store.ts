import { Router, raw } from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import Stripe from "stripe";
import { prisma, parseJson, nextOrderNumber } from "../db.js";
import { pickShipping, priceTotals, taxRateFor } from "../money.js";
import { escapeHtml, htmlToText } from "../html.js";
import { sendMail } from "../mail.js";
import { rateLimit } from "../rateLimit.js";
import { expandFaqShortcodes, faqId, getFaqGroup } from "../faq.js";
import { taxBreakdownFor } from "../money.js";
import { latestPosts } from "../instagram.js";
import { expandTestimonialShortcodes, getHomeTestimonials } from "../testimonials.js";
import { sendMetaPurchase } from "../metaCapi.js";
import { alertLowStock } from "../lowStock.js";
import { discountFor, takeUse, releaseDiscount } from "../discounts.js";
import { canSell, shouldDecrement, takeStock, onHand, reservedUnits, allocateSale } from "../stock.js";
import { stripe } from "../stripe.js";
import { createCheckoutSession } from "../checkout.js";
import { imageUrls } from "../storage.js";
import { sendOrderConfirmation } from "../orderEmails.js";
import { festivalPageHandles, publicFestivalPage } from "../festivalPages.js";
import { loadPrefs } from "./onlineStore.js";
import { loadProductListingSettings } from "../productListingSettings.js";
import { loadProductDetailSettings } from "../productDetailSettings.js";
import { loadProductFilters } from "../productFilters.js";
import { publicPolicy, publishedPolicies } from "./policies.js";
import { publicCollection, publicCollections } from "./collections.js";
import { publicPost, publicPosts } from "./blog.js";
import { publicGallery } from "./gallery.js";
import { stripeTax, recordTax } from "../tax.js";
import { screenOrder, flag } from "../fraud.js";
import { emitOrder } from "../webhooks.js";
import { recoverCart, validUnsubscribe } from "../abandoned.js";
import { issueForPaidOrder, releaseForOrder, reserve, splitPayment, usableCard } from "../giftCards.js";
import { festivalFaqIds, linkStaticFaqQuestions, searchContent, searchScorer, type SearchHit } from "../storeSearch.js";

// Public storefront API: catalog, quote, checkout. Plus Stripe webhook.
export const storeRouter = Router();

const bad = (msg: string, status = 400) => Object.assign(new Error(msg), { status });

storeRouter.get("/markets", async (_req, res) => {
  const markets = await prisma.market.findMany({ where: { active: true }, include: { shippingRates: true, regions: { orderBy: { name: "asc" } } } });
  res.json(markets.map((m) => ({ ...m, countries: parseJson<string[]>(m.countries, []) })));
});

// Store name, announcement, menus: one call for the storefront layout.
storeRouter.get("/site", async (_req, res) => res.json(await loadPrefs()));
storeRouter.get("/product-listing", async (_req, res) => res.json(await loadProductListingSettings()));
storeRouter.get("/product-filters", async (_req, res) => res.json(await loadProductFilters()));
storeRouter.get("/product-detail", async (_req, res) => res.json(await loadProductDetailSettings()));

// QR / barcode landing: SKU or barcode -> the product page (variant highlighted) in the requested market, else the first market selling it.
storeRouter.get("/lookup/:code", async (req, res) => {
  const code = req.params.code.trim().slice(0, 64);
  const v = code ? await prisma.variant.findFirst({ where: { OR: [{ sku: code }, { barcode: code }, { levels: { some: { OR: [{ sku: code }, { barcode: code }] } } }], qrActive: true, product: { status: "active" } }, include: { product: { include: { markets: { include: { market: true } } } } } }) : null;
  const markets = v?.product.markets.map((m) => m.market).filter((m) => m.active) ?? [];
  const wanted = String(req.query.market ?? "").toUpperCase();
  const m = markets.find((x) => x.code === wanted) ?? markets[0];
  if (!v || !m) return void res.status(404).json({ error: "not found" });
  res.json({ market: m.code, handle: v.product.handle, variantId: v.id });
});

// Order status for the customer: needs BOTH the order number and the email on the order, so numbers can't be walked through.
storeRouter.post("/order-status", async (req, res) => {
  const d = z.object({ number: z.coerce.number().int().min(1).max(99_999_999), email: z.string().trim().toLowerCase().email() }).safeParse(req.body);
  const miss = () => res.status(404).json({ error: "We couldn't find an order with that number and email." });
  if (!d.success) return void miss();
  const o = await prisma.order.findFirst({ where: { number: d.data.number, status: { not: "draft" }, customer: { email: d.data.email } }, include: { items: true, market: { select: { code: true } } } });
  if (!o) return void miss();
  res.json({
    number: o.number, placedAt: o.createdAt, currency: o.currency, total: o.total, refunded: o.refundedAmount,
    status: o.status, paymentStatus: o.paymentStatus, inStore: o.channel === "in_store",
    items: o.items.map((i) => ({ title: i.title, quantity: i.quantity })),
    carrier: o.carrier, trackingNumber: o.trackingNumber, trackingUrl: o.trackingUrl && /^https:\/\//.test(o.trackingUrl) ? o.trackingUrl : null, shippedAt: o.shippedAt,
  });
});

// Visitor tracking beacon (doc §8): anonymous events, no IP or user agent stored. Bad input is dropped silently.
const trackInput = z.object({
  sid: z.string().regex(/^[a-z0-9]{8,40}$/i),
  type: z.enum(["page_view", "view_item", "add_to_cart", "begin_checkout", "purchase", "page_leave"]),
  path: z.string().max(300).startsWith("/"),
  title: z.string().max(190).default(""),
  market: z.string().max(8).default(""),
  source: z.string().max(100).default("direct"),
  medium: z.string().max(100).default(""),
  campaign: z.string().max(100).default(""),
  seconds: z.number().int().min(0).max(4 * 3600).optional(),
});
storeRouter.post("/track", async (req, res) => {
  const d = trackInput.safeParse(req.body);
  if (d.success) {
    const x = d.data;
    // keep the path only (query strings can carry emails or tokens)
    await prisma.trackEvent.create({ data: { sessionId: x.sid, type: x.type, path: x.path.split(/[?#]/)[0], title: x.title, market: x.market.toUpperCase(), source: x.source.toLowerCase(), medium: x.medium.toLowerCase(), campaign: x.campaign.toLowerCase(), durationSec: x.seconds ?? null } }).catch(() => {});
  }
  res.status(204).end();
});

// Latest Instagram posts (empty until INSTAGRAM_ACCESS_TOKEN is set).
storeRouter.get("/instagram", async (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=300");
  res.json({ posts: await latestPosts(9) });
});

const contactInput = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().max(254).email(),
  phone: z.string().trim().max(45).optional(),
  message: z.string().trim().min(1).max(4000),
  consent: z.literal(true),
});

storeRouter.post("/contact", rateLimit({ windowMs: 15 * 60_000, max: 5 }), async (req, res) => {
  const contact = contactInput.safeParse(req.body);
  if (!contact.success) {
    return void res.status(400).json({ error: "Enter your name, a valid email address and a message, and agree to the Privacy Policy." });
  }

  const { name, email, phone, message } = contact.data;
  const text = [`Name: ${name}`, `Email: ${email}`, ...(phone ? [`Phone: ${phone}`] : []), "", message].join("\n");
  const result = await sendMail({
    kind: "contact",
    to: "utsavvibe@gmail.com",
    replyTo: email,
    subject: "New Utsav Vibe contact message",
    text,
    html: `<p>${escapeHtml(text).replace(/\r?\n/g, "<br>")}</p>`,
  });

  if (result.status !== "sent") {
    return void res.status(503).json({ error: "We couldn't send your message. Please try again or email us directly." });
  }
  res.status(204).end();
});

// Redirect table for the storefront proxy (old URL -> new URL). Public: it only maps addresses that already exist on the old site.
storeRouter.get("/redirects", async (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=30");
  res.json((await prisma.redirect.findMany({ select: { fromPath: true, toPath: true }, take: 5000 })).map((r) => [r.fromPath, r.toPath]));
});

storeRouter.get("/testimonials/home", async (_req, res) => res.json(await getHomeTestimonials()));

storeRouter.get("/faq/:id", async (req, res) => {
  const id = faqId.safeParse(req.params.id);
  const group = id.success ? await getFaqGroup(id.data) : null;
  res.json(group && { id: group.id, name: group.name, items: group.items });
});

storeRouter.get("/policies", async (_req, res) => res.json(await publishedPolicies()));
storeRouter.get("/policies/:key", async (req, res) => {
  const p = await publicPolicy(req.params.key);
  if (!p) return void res.status(404).json({ error: "not found" });
  const { html: content, testimonialEmbeds } = await expandTestimonialShortcodes(await expandFaqShortcodes(p.content));
  res.json({ ...p, content, testimonialEmbeds });
});

for (const handle of festivalPageHandles) {
  storeRouter.get("/" + handle + "-page", async (_req, res) => {
    const page = await publicFestivalPage(handle);
    if (!page) return void res.status(404).json({ error: "page not found" });
    res.json({ ...page, faqId: festivalFaqIds[handle] ?? null });
  });
}

storeRouter.get("/pages", async (_req, res) => {
  res.json(await prisma.page.findMany({ where: { visible: true }, orderBy: { title: "asc" }, select: { handle: true, title: true } }));
});

storeRouter.get("/pages/:handle", async (req, res) => {
  const p = await prisma.page.findFirst({ where: { handle: req.params.handle, visible: true }, select: { handle: true, title: true, content: true, seoTitle: true, seoDescription: true, updatedAt: true } });
  if (!p) return void res.status(404).json({ error: "not found" });
  const isFaq = p.handle === "faq";
  const html = isFaq ? linkStaticFaqQuestions(p.content) : p.content;
  const { html: content, testimonialEmbeds } = await expandTestimonialShortcodes(await expandFaqShortcodes(html, isFaq ? "section" : "inline"));
  res.json({ ...p, content, testimonialEmbeds });
});

storeRouter.get("/collections", async (_req, res) => res.json(await publicCollections()));
storeRouter.get("/gallery", async (_req, res) => res.json(await publicGallery()));
storeRouter.get("/blog", async (_req, res) => res.json(await publicPosts()));
storeRouter.get("/blog/:handle", async (req, res) => {
  const p = await publicPost(req.params.handle);
  if (!p) return void res.status(404).json({ error: "not found" });
  const { html: contentHtml, testimonialEmbeds } = await expandTestimonialShortcodes(await expandFaqShortcodes(p.contentHtml));
  res.json({ ...p, contentHtml, testimonialEmbeds });
});

const publicProduct = (
  p: { trackInventory?: boolean; continueSelling?: boolean; seoTitle?: string; seoDescription?: string | null; images?: { id: string; alt: string }[]; markets?: { regions: string | null }[]; id: string; handle: string; title: string; description: string; tags: string; variants: { id: string; title: string; options: string; sku?: string | null; barcode?: string | null; inventory: number; levels?: { quantity: number }[]; imageId?: string | null; prices: { amount: number; compareAt: number | null }[] }[] },
  currency: string,
) => ({
  id: p.id,
  handle: p.handle,
  title: p.title,
  description: htmlToText(p.description),
  descriptionHtml: p.description, // sanitized when saved
  seoTitle: p.seoTitle || "",
  seoDescription: p.seoDescription || "",
  tags: parseJson<string[]>(p.tags, []),
  currency,
  images: (p.images ?? []).map((i) => ({ alt: i.alt, ...imageUrls(i.id) })),
  // empty = sold across the whole market; otherwise only these province/state codes
  regions: parseJson<string[]>(p.markets?.[0]?.regions ?? "[]", []),
  variants: p.variants.map((v) => ({
    id: v.id,
    title: v.title,
    options: parseJson(v.options, {}),
    imageUrl: v.imageId && (p.images ?? []).some((i) => i.id === v.imageId) ? imageUrls(v.imageId).url : null,
    sku: (v as { sku?: string | null }).sku ?? null,
    barcode: (v as { barcode?: string | null }).barcode ?? null,
    // scarcity note only when it's true and small
    // the market's own count (what the cart and checkout use), else the variant total
    stockLeft: (p.trackInventory ?? true) && !p.continueSelling && (v.levels?.[0]?.quantity ?? v.inventory) > 0 && (v.levels?.[0]?.quantity ?? v.inventory) <= 5 ? (v.levels?.[0]?.quantity ?? v.inventory) : null,
    inStock: canSell({ trackInventory: p.trackInventory ?? true, continueSelling: p.continueSelling ?? false }, v.levels?.[0]?.quantity ?? v.inventory),
    price: v.prices[0]?.amount ?? null,
    compareAt: v.prices[0]?.compareAt ?? null,
  })),
});

const catalogQuery = (marketId: string) => ({
  status: "active",
  markets: { some: { marketId } },
});

const catalogInclude = (marketId: string) => ({
  images: { orderBy: { position: "asc" } },
  markets: { where: { marketId } },
  variants: { include: { prices: { where: { marketId } }, levels: { where: { marketId } } } },
} as const);

storeRouter.get("/markets/:code/products", async (req, res) => {
  const market = await prisma.market.findFirst({ where: { code: req.params.code, active: true } });
  if (!market) return void res.status(404).json({ error: "market not found" });
  const products = await prisma.product.findMany({
    where: catalogQuery(market.id),
    include: catalogInclude(market.id),
    orderBy: { createdAt: "desc" },
  });
  res.json(products.map((p) => publicProduct(p, market.currency)));
});

const productSelectionInput = z.object({ ids: z.array(z.string().min(1).max(100)).max(12) });
storeRouter.post("/markets/:code/products/selection", async (req, res) => {
  const { ids } = productSelectionInput.parse(req.body);
  const market = await prisma.market.findFirst({ where: { code: req.params.code.toUpperCase(), active: true } });
  if (!market) return void res.status(404).json({ error: "market not found" });
  res.set("Cache-Control", "no-store");
  if (!ids.length) return void res.json([]);
  const products = await prisma.product.findMany({
    where: { ...catalogQuery(market.id), id: { in: ids } },
    include: catalogInclude(market.id),
  });
  const byId = new Map(products.map((product) => [product.id, product]));
  res.json([...new Set(ids)].flatMap((id) => {
    const product = byId.get(id);
    return product ? [publicProduct(product, market.currency)] : [];
  }));
});

// A collection's products as the market sees them (active and sold there), in the collection's order.
storeRouter.get("/markets/:code/collections/:handle", async (req, res) => {
  const market = await prisma.market.findFirst({ where: { code: req.params.code, active: true } });
  const c = market && (await publicCollection(req.params.handle));
  if (!market || !c) return void res.status(404).json({ error: "not found" });
  const products = await prisma.product.findMany({
    where: { ...catalogQuery(market.id), id: { in: c.productIds } },
    include: { images: { orderBy: { position: "asc" } }, markets: { where: { marketId: market.id } }, variants: { include: { prices: { where: { marketId: market.id } }, levels: { where: { marketId: market.id } } } } },
  });
  const order = new Map(c.productIds.map((id, i) => [id, i]));
  products.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const { html: descriptionHtml, testimonialEmbeds } = await expandTestimonialShortcodes(await expandFaqShortcodes(c.collection.descriptionHtml));
  res.json({ ...c.collection, descriptionHtml, testimonialEmbeds, products: products.map((p) => publicProduct(p, market.currency)) });
});

storeRouter.get("/markets/:code/search", async (req, res) => {
  const market = await prisma.market.findFirst({ where: { code: req.params.code.toUpperCase(), active: true } });
  if (!market) return void res.status(404).json({ error: "market not found" });
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
  if (!q || !/[\p{L}\p{N}]/u.test(q)) return void res.json({ groups: [], products: [], matches: [] });
  const preview = req.query.preview === "1";
  const limit = preview ? 4 : undefined;
  const code = market.code.toLowerCase();
  const score = searchScorer(q);
  const products = await prisma.product.findMany({
    where: catalogQuery(market.id),
    include: {
      images: { orderBy: { position: "asc" } },
      markets: { where: { marketId: market.id } },
      variants: { include: { prices: { where: { marketId: market.id } }, levels: { where: { marketId: market.id } } } },
    },
  });
  const productHref = (handle: string) => "/" + code + "/products/" + encodeURIComponent(handle);
  const content = searchContent(code, score, products.map((p) => ({ href: productHref(p.handle), html: p.description })), limit);

  const matches = products.flatMap((product) => {
    const text = htmlToText(product.description);
    const entries = product.variants.length ? product.variants : [null];
    return entries.flatMap((variant) => {
      const title = variant?.title && !/^default( title)?$/i.test(variant.title) ? product.title + " - " + variant.title : product.title;
      const options = variant ? Object.values(parseJson<Record<string, string>>(variant.options, {})) : [];
      const keywords = [product.handle, product.vendor, product.productType, product.tags, variant?.title, variant?.sku, variant?.barcode, ...options].join(" ");
      const relevance = Math.max(score(product.title, keywords, text), score(title, keywords, text));
      if (!relevance) return [];
      const href = productHref(product.handle) + (variant ? "?variant=" + encodeURIComponent(variant.id) : "");
      const available = !!variant && variant.prices.length > 0 && canSell(product, variant.levels[0]?.quantity ?? variant.inventory);
      return [{ productId: product.id, variantId: variant?.id ?? null, title, href, relevance, available }];
    });
  }).sort((a, b) => b.relevance - a.relevance || Number(b.available) - Number(a.available) || a.title.localeCompare(b.title) || a.href.localeCompare(b.href));

  const groups = await content;
  if (preview) {
    const hits = new Map<string, SearchHit>();
    for (const match of matches) {
      if (!hits.has(match.productId)) hits.set(match.productId, { title: match.title, href: match.href });
      if (hits.size === limit) break;
    }
    res.json({ groups: hits.size ? [{ name: "Products", results: [...hits.values()] }, ...groups] : groups });
    return;
  }
  const ids = new Set(matches.map(({ productId }) => productId));
  res.json({
    groups,
    products: products.filter((p) => ids.has(p.id)).map((p) => publicProduct(p, market.currency)),
    matches: matches.map(({ productId, variantId }) => ({ productId, variantId })),
  });
});

storeRouter.get("/markets/:code/products/:handle", async (req, res) => {
  const market = await prisma.market.findFirst({ where: { code: req.params.code, active: true } });
  const product =
    market &&
    (await prisma.product.findFirst({
      where: { ...catalogQuery(market.id), handle: req.params.handle },
      include: { images: { orderBy: { position: "asc" } }, markets: { where: { marketId: market.id } }, variants: { include: { prices: { where: { marketId: market.id } }, levels: { where: { marketId: market.id } } } } },
    }));
  if (!market || !product) return void res.status(404).json({ error: "not found" });
  const { html: descriptionHtml, testimonialEmbeds } = await expandTestimonialShortcodes(await expandFaqShortcodes(product.description));
  const detail = publicProduct(product, market.currency);
  res.json({
    ...detail,
    descriptionHtml,
    testimonialEmbeds,
    variants: detail.variants.map((variant, index) => {
      const { packageLengthIn, packageWidthIn, packageHeightIn, packageWeightG, showPackaging } = product.variants[index];
      if (!product.physical || product.isGiftCard || !showPackaging) return variant;
      return {
        ...variant,
        packaging: { lengthIn: packageLengthIn, widthIn: packageWidthIn, heightIn: packageHeightIn, weightG: packageWeightG },
      };
    }),
  });
});

const cartInput = z.object({
  marketCode: z.string(),
  items: z.array(z.object({ variantId: z.string(), quantity: z.number().int().min(1).max(99) })).min(1),
  shippingRateId: z.string().optional(),
  region: z.string().max(8).optional(), // province/state code, drives tax
  giftCardCode: z.string().trim().max(40).optional(),
  discountCode: z.string().trim().max(40).optional(),
  consent: z.boolean().optional(), // shopper accepted marketing cookies (allows the server-side Meta purchase event)
  // when known, lets Stripe Tax (if switched on) work out the tax for the destination
  address: z.object({ country: z.string().length(2), postcode: z.string().max(20), line1: z.string().max(200).optional(), city: z.string().max(100).optional(), region: z.string().max(8).optional() }).optional(),
});

// 409 with a customer-friendly message for the first cart line that can't be fulfilled.
function stockProblem(stock: { title: string; available: number | null; ok: boolean }[]) {
  const s = stock.find((x) => !x.ok);
  if (s) throw bad(s.available ? `Only ${s.available} of ${s.title} available. Update your cart.` : `${s.title} is sold out. Remove it from your cart.`, 409);
}

// Server-side pricing: never trust client prices.
async function priceCart(d: z.infer<typeof cartInput>) {
  const market = await prisma.market.findFirst({ where: { code: d.marketCode, active: true }, include: { shippingRates: true, regions: true } });
  if (!market) throw bad("unknown market");
  const region = d.region?.toUpperCase();
  if (region && market.regions.length && !market.regions.some((r) => r.code === region)) throw bad(`unknown region ${region}`);
  const lines = [];
  const images: Record<string, string> = {}; // variantId -> thumbnail for the cart
  const units: { productId: string; unitPrice: number; quantity: number }[] = []; // for buy-X-get-Y codes
  const stock: { variantId: string; title: string; requested: number; available: number | null; ok: boolean }[] = [];
  for (const it of d.items) {
    const v = await prisma.variant.findUnique({
      where: { id: it.variantId },
      include: { product: { include: { markets: true, images: { orderBy: { position: "asc" }, take: 1, select: { id: true } } } }, prices: { where: { marketId: market.id } } },
    });
    if (!v || v.product.status !== "active" || !v.product.markets.some((m) => m.marketId === market.id) || !v.prices[0])
      throw bad(`item not available in ${market.name}`);
    const sold = parseJson<string[]>(v.product.markets.find((m) => m.marketId === market.id)?.regions ?? "[]", []);
    if (region && sold.length && !sold.includes(region)) throw bad(`${v.product.title} is not available in ${market.regions.find((r) => r.code === region)?.name ?? region}`);
    // never throws: the cart shows "Out of stock" / "Only X available" and checkout re-checks under a lock
    const have = await onHand(prisma, v.id, market.id);
    const unlimited = !v.product.trackInventory || v.product.continueSelling;
    stock.push({ variantId: v.id, title: v.title === "Default" ? v.product.title : `${v.product.title} — ${v.title}`, requested: it.quantity, available: unlimited ? null : Math.max(0, have), ok: canSell(v.product, have, it.quantity) });
    const img = v.imageId ?? v.product.images[0]?.id;
    if (img) images[v.id] = imageUrls(img).thumbUrl;
    units.push({ productId: v.productId, unitPrice: v.prices[0].amount, quantity: it.quantity });
    lines.push({
      variantId: v.id,
      title: v.title === "Default" ? v.product.title : `${v.product.title} — ${v.title}`,
      quantity: it.quantity,
      unitPrice: v.prices[0].amount,
      weightG: v.weightG,
      taxable: v.product.chargeTax,
      physical: v.product.physical,
      giftCard: v.product.isGiftCard,
    });
  }
  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const taxableSubtotal = lines.filter((l) => l.taxable).reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const taxRateBps = taxRateFor(market, region);
  const ship = pickShipping(market.shippingRates, subtotal, d.shippingRateId);
  // nothing physical in the cart (digital/service only) means nothing to ship
  // a discount code: percent or fixed off the items, or free shipping
  const dc = await discountFor(d.discountCode, { currency: market.currency, subtotal, units: units });
  const discount = dc?.amount ?? 0;
  const shipping = lines.some((l) => l.physical) ? (dc?.freeShipping ? 0 : ship.amount) : 0;
  let { tax, total } = priceTotals({ subtotal, taxableSubtotal, discount, taxRateBps, inclusive: market.taxInclusive, shipping });
  let taxCalcId: string | null = null;
  if (!discount && d.address?.postcode && d.address.line1 && JSON.parse(market.countries).includes(d.address.country.toUpperCase())) {
    const st = await stripeTax({ currency: market.currency, inclusive: market.taxInclusive, lines, shipping, address: { ...d.address, country: d.address.country.toUpperCase(), region: d.address.region ?? region } });
    if (st) {
      tax = st.tax;
      taxCalcId = st.id;
      total = subtotal + shipping + (market.taxInclusive ? 0 : tax);
    }
  }
  const freeOver = ship.rate?.freeOverAmount ?? null;
  const freeShippingRemaining = freeOver != null && lines.some((l) => l.physical) && subtotal < freeOver ? freeOver - subtotal : null;
  return { market, region, taxRateBps, lines, images, stock, dc, discount, subtotal, tax, shipping, shippingRate: ship.rate, total, taxCalcId, freeShippingRemaining };
}

// Gift card for this cart, or null. Gift cards can't pay for gift cards (keeps card-to-card laundering and fee dodging out).
const codeMisses = new Map<string, { n: number; until: number }>();
async function giftCardFor(q: Awaited<ReturnType<typeof priceCart>>, code?: string, ip = "?") {
  if (!code) return null;
  const m = codeMisses.get(ip);
  if (m && m.until > Date.now() && m.n >= 8) throw Object.assign(new Error("Too many wrong gift card codes. Try again in 15 minutes."), { status: 429 });
  if (q.lines.some((l) => l.giftCard)) throw bad("Gift cards can't be used to buy gift cards");
  const card = await usableCard(code, q.market.currency).catch((e) => {
    const cur = codeMisses.get(ip);
    codeMisses.set(ip, { n: (cur && cur.until > Date.now() ? cur.n : 0) + 1, until: cur && cur.until > Date.now() ? cur.until : Date.now() + 15 * 60_000 });
    throw e;
  });
  return { card, ...splitPayment(card.balance, q.total, q.subtotal - q.discount + (q.market.taxInclusive ? 0 : q.tax)) };
}

storeRouter.post("/quote", async (req, res) => {
  const d = cartInput.parse(req.body);
  const q = await priceCart(d);
  const gc = await giftCardFor(q, d.giftCardCode, req.ip);
  res.json({ images: q.images, discount: q.discount, discountCode: q.dc?.code ?? null, discountLabel: q.dc?.label ?? null, stock: q.stock, currency: q.market.currency, taxInclusive: q.market.taxInclusive, taxRateBps: q.taxRateBps, region: q.region ?? null, taxSource: q.taxCalcId ? "stripe" : "market", freeShippingRemaining: q.freeShippingRemaining, lines: q.lines, subtotal: q.subtotal, tax: q.tax, taxBreakdown: parseJson<{ name: string; amount: number }[]>(taxBreakdownFor(q.market, q.region, q.tax) ?? "[]", []), shipping: q.shipping, total: q.total, giftCardApplied: gc?.applied ?? 0, amountDue: q.total - (gc?.applied ?? 0), giftCardBalance: gc?.card.balance ?? null });
});

storeRouter.post("/checkout", async (req, res) => {
  const d = cartInput
    .extend({
      email: z.string().email(),
      name: z.string().min(1),
      phone: z.string().optional(),
      marketing: z.boolean().optional(), // ticked "email me reminders"
      embedded: z.boolean().optional(), // pay on our page with Stripe's secure card fields instead of redirecting
      address: z.object({ line1: z.string().default(""), line2: z.string().optional(), city: z.string().default(""), region: z.string().optional(), postcode: z.string().default(""), country: z.string().length(2) }), // no delivery: only country (+ province for tax) is needed
    })
    .parse(req.body);
  const q = await priceCart({ ...d, region: d.address.region });
  stockProblem(q.stock); // stop before any order or payment exists
  if (q.market.regions.length && !q.region) throw bad("select your province/state");
  if (!JSON.parse(q.market.countries).includes(d.address.country)) throw bad(`${q.market.name} market does not ship to ${d.address.country}`);
  // card-testing / spam guard: a few unpaid checkouts per email per hour is plenty
  const stuck = await prisma.order.count({ where: { customer: { email: d.email }, paymentStatus: "pending", status: "open", createdAt: { gt: new Date(Date.now() - 3600_000) } } });
  if (stuck >= 5) throw Object.assign(new Error("Too many unfinished checkouts for this email. Please finish one, or try again later."), { status: 429 });
  const gc = await giftCardFor(q, d.giftCardCode, req.ip);
  const applied = gc?.applied ?? 0;
  const covered = !!gc && applied === q.total; // (can only happen when shipping is free or the cart is items only) // the gift card pays everything: no Stripe session needed

  if (q.discount > 0 && q.total - applied > 0 && q.total - applied < 50) throw bad("The total after the discount is too small to pay online. Remove the code or add an item.");
  const order = await prisma.$transaction(async (tx) => {
    if (q.dc) await takeUse(tx, q.dc.record.id); // one use of the code, taken atomically with the order
    // Last-unit protection: lock the variants, then count on-hand minus what other unpaid checkouts hold. Two buyers of the
    // last unit queue on the lock; the second sees it reserved and is turned away before any payment is created.
    const ids = [...new Set(q.lines.map((l) => l.variantId))].sort();
    await tx.$queryRaw(Prisma.sql`SELECT id FROM Variant WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`);
    for (const l of q.lines) {
      const v = await tx.variant.findUnique({ where: { id: l.variantId }, include: { product: { select: { trackInventory: true, continueSelling: true, title: true } } } });
      if (!v) throw bad("item no longer available", 409);
      const free = (await onHand(tx, v.id, q.market.id)) - (await reservedUnits(tx, v.id, q.market.id));
      if (!canSell(v.product, free, l.quantity)) throw bad(free > 0 ? `Only ${free} of ${l.title} available right now. Update your cart.` : `${l.title} is sold out. Remove it from your cart.`, 409);
    }
    const customer = await tx.customer.upsert({
      where: { email: d.email },
      create: { email: d.email, name: d.name, phone: d.phone, tags: "[]", notes: "", acceptsEmail: !!d.marketing },
      update: { name: d.name, phone: d.phone ?? undefined, ...(d.marketing ? { acceptsEmail: true } : {}) },
    });
    const o = await tx.order.create({
      data: {
        number: await nextOrderNumber(tx),
        customerId: customer.id,
        marketId: q.market.id,
        currency: q.market.currency,
        subtotal: q.subtotal,
        tax: q.tax,
        taxBreakdown: taxBreakdownFor(q.market, q.region, q.tax),
        metaConsent: !!d.consent,
        shipping: q.shipping,
        total: q.total,
        ...(q.dc ? { discount: q.discount, discountNote: q.dc.label, discountCode: q.dc.code } : {}),
        shippingName: d.name,
        shippingAddress: JSON.stringify(d.address),
        tags: "[]",
        notes: "",
        items: { create: q.lines },
        taxCalcId: q.taxCalcId,
        ...(applied > 0 ? { giftCardCode: gc!.card.code, giftCardAmount: applied } : {}),
        ...(covered ? { paymentStatus: "paid", paymentMethod: "gift_card" } : {}),
      },
    });
    if (applied > 0) await reserve(tx, gc!.card.id, applied, o.id);
    if (covered) {
      for (const i of q.lines) {
        const v = await tx.variant.findUnique({ where: { id: i.variantId }, include: { product: { select: { trackInventory: true } } } });
        if (v && shouldDecrement(v.product)) await takeStock(tx, i.variantId, i.quantity, o.marketId);
      }
    }
    return o;
  });
  if (covered) {
    void sendOrderConfirmation(order.id);
    void recordTax(q.taxCalcId, order.number);
    void emitOrder("order.paid", order.id);
    void screenOrder(order.id, null);
    return void res.json({ url: `${process.env.STOREFRONT_URL}/${q.market.code.toLowerCase()}/order/${order.number}`, orderNumber: order.number });
  }

  if (d.embedded) {
    // Card details are typed into Stripe's own fields (Payment Element), so card numbers never reach this server.
    try {
      const pi = await stripe().paymentIntents.create({
        amount: q.total - applied,
        currency: q.market.currency.toLowerCase(),
        automatic_payment_methods: { enabled: true },
        receipt_email: d.email,
        description: `Order #${order.number}`,
        metadata: { orderId: order.id, orderNumber: String(order.number), marketCode: q.market.code },
      }, { idempotencyKey: `pi-${order.id}` });
      await prisma.order.update({ where: { id: order.id }, data: { stripePaymentIntentId: pi.id } });
      return void res.json({ clientSecret: pi.client_secret, orderNumber: order.number, returnUrl: `${process.env.STOREFRONT_URL}/${q.market.code.toLowerCase()}/order/${order.number}` });
    } catch (e) {
      await prisma.order.update({ where: { id: order.id }, data: { paymentStatus: "failed", status: "cancelled" } });
      await releaseForOrder(order.id);
      await releaseDiscount(order.id);
      throw e;
    }
  }

  let session: Stripe.Checkout.Session;
  try {
    session = await createCheckoutSession({
      orderId: order.id,
      orderNumber: order.number,
      marketCode: q.market.code,
      currency: q.market.currency,
      taxInclusive: q.market.taxInclusive,
      taxRateBps: q.taxRateBps,
      lines: q.lines.map((l) => ({ ...l, imageUrl: q.images[l.variantId] ? `${process.env.STOREFRONT_URL}${q.images[l.variantId].replace('-thumb', '')}` : undefined })),
      tax: q.tax,
      discount: q.discount + applied,
      discountNote: q.discount && applied ? "Discount code + gift card" : q.discount ? `Code ${q.dc?.code}` : applied ? "Gift card" : undefined,
      shipping: q.shipping,
      shippingName: q.shippingRate?.name ?? "Shipping",
      email: d.email,
    });
  } catch (e) {
    // don't leave a pending order behind if Stripe rejects the session, and give the gift card its money back
    await prisma.order.update({ where: { id: order.id }, data: { paymentStatus: "failed", status: "cancelled" } });
    await releaseForOrder(order.id);
    await releaseDiscount(order.id);
    throw e;
  }
  await prisma.order.update({ where: { id: order.id }, data: { stripeSessionId: session.id } });
  res.json({ url: session.url, orderNumber: order.number });
});

// Public Stripe key for the card fields on the cart page (safe to expose; the secret key never leaves the server).
storeRouter.get("/payment-config", (_req, res) => {
  res.json({ publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || null });
});

/**
 * An order has been paid (Stripe Checkout, a card reader, or a payment link): flip it to paid exactly once, take stock, then email,
 * issue gift cards, screen for fraud and tell integrations. Idempotent: a repeat call for the same order does nothing.
 */
export async function settlePaidOrder(orderId: string, paymentIntentId: string | null) {
  // idempotent: only the first delivery flips pending -> paid and decrements stock
  const conflicts: string[] = [];
  const newlyPaid = await prisma.$transaction(async (tx) => {
    const flipped = await tx.order.updateMany({
      where: { id: orderId, paymentStatus: "pending" },
      data: { paymentStatus: "paid", paymentMethod: "stripe", stripePaymentIntentId: paymentIntentId },
    });
    if (!flipped.count) return false;
    await tx.order.updateMany({ where: { id: orderId, status: "draft" }, data: { status: "open" } });
    // a sale made at the counter is handed over on the spot: nothing to pick, pack or ship
    await tx.order.updateMany({ where: { id: orderId, status: "open", channel: "in_store" }, data: { status: "fulfilled", shippedAt: new Date() } });
    const items = await tx.orderItem.findMany({ where: { orderId } });
    const paidOrder = await tx.order.findUnique({ where: { id: orderId }, select: { marketId: true, locationId: true } });
    let supplier: string | null = null; // the location that supplied most of this order
    for (const i of items) {
      if (!i.variantId) continue;
      const v = await tx.variant.findUnique({ where: { id: i.variantId }, include: { product: { select: { trackInventory: true, continueSelling: true } } } });
      if (v && shouldDecrement(v.product)) {
        // last-resort check: payment arrived but the units are gone (e.g. checkout older than the reservation window)
        if (paidOrder && !v.product.continueSelling && (await onHand(tx, i.variantId, paidOrder.marketId)) < i.quantity) conflicts.push(i.title);
        await takeStock(tx, i.variantId, i.quantity, paidOrder?.marketId);
        if (paidOrder?.marketId) supplier ??= await allocateSale(tx, i.variantId, i.quantity, paidOrder.marketId, paidOrder.locationId);
      }
    }
    if (supplier && !paidOrder?.locationId) {
      const l = await tx.location.findUnique({ where: { id: supplier }, select: { name: true } });
      await tx.order.update({ where: { id: orderId }, data: { locationId: supplier, locationName: l?.name ?? null } });
    }
    return true;
  });
  if (newlyPaid && conflicts.length) {
    const o = await prisma.order.findUnique({ where: { id: orderId }, select: { tags: true, notes: true } });
    const tags = new Set<string>(parseJson<string[]>(o?.tags ?? "[]", [])); tags.add("stock-conflict");
    await prisma.order.update({ where: { id: orderId }, data: { tags: JSON.stringify([...tags]), notes: `${o?.notes ? o.notes + "\n" : ""}Oversold: paid, but not enough stock for ${conflicts.join(", ")}. Restock, or refund the customer.` } });
  }
  // after the commit, and never allowed to fail the webhook (Stripe would retry and we'd double-process)
  if (newlyPaid) {
    void sendOrderConfirmation(orderId);
    void issueForPaidOrder(orderId);
    void emitOrder("order.paid", orderId);
    void sendMetaPurchase(orderId);
    void afterPaid(orderId, paymentIntentId);
    void (async () => { const po = await prisma.order.findUnique({ where: { id: orderId }, select: { marketId: true, items: { select: { variantId: true, quantity: true } } } }); if (po) await alertLowStock(po.items, po.marketId); })();
  }
  return newlyPaid;
}

// Mounted with raw body (see index.ts) so signature verification works.
export async function stripeWebhook(req: Request, res: Response) {
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(req.body, req.header("stripe-signature") ?? "", process.env.STRIPE_WEBHOOK_SECRET ?? "");
  } catch (e) {
    return void res.status(400).send(`webhook error: ${(e as Error).message}`);
  }

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.expired") {
    const s = event.data.object as Stripe.Checkout.Session;
    const orderId = s.metadata?.orderId;
    if (orderId) {
      if (event.type === "checkout.session.expired") {
        // an expired payment link on a draft just clears the link; the draft stays editable
        await prisma.order.updateMany({ where: { id: orderId, status: "draft" }, data: { paymentLinkUrl: null, stripeSessionId: null } });
        const expired = await prisma.order.updateMany({ where: { id: orderId, paymentStatus: "pending", status: { not: "draft" } }, data: { paymentStatus: "failed", status: "cancelled" } });
        if (expired.count) { await releaseForOrder(orderId); await releaseDiscount(orderId); }
      } else {
        await settlePaidOrder(orderId, typeof s.payment_intent === "string" ? s.payment_intent : null);
      }
    }
  }
  // Embedded card form: the PaymentIntent carries the order id. A failed attempt leaves the order pending so the shopper can retry.
  if (event.type === "payment_intent.succeeded") {
    const pi = event.data.object as Stripe.PaymentIntent;
    if (pi.metadata?.orderId) await settlePaidOrder(pi.metadata.orderId, pi.id);
  }
  if (event.type === "charge.refunded") {
    const ch = event.data.object as Stripe.Charge;
    const pi = ch.payment_intent;
    if (typeof pi === "string") {
      // a partial refund (done in the Stripe Dashboard or from the order page) only records the amount; the order is "refunded" once everything is back
      const o = await prisma.order.findFirst({ where: { stripePaymentIntentId: pi } });
      if (o) {
        const fullRefund = ch.amount_refunded >= ch.amount;
        await prisma.order.update({ where: { id: o.id }, data: { refundedAmount: Math.max(o.refundedAmount, ch.amount_refunded), ...(fullRefund ? { paymentStatus: "refunded" } : {}) } });
        if (fullRefund) void emitOrder("order.refunded", o.id);
      }
    }
  }
  // Disputes, early fraud warnings and Radar reviews raise the order's risk so staff see it on the order.
  const chargeOrder = async (chargeId: unknown) => {
    if (typeof chargeId !== "string") return null;
    const ch = await stripe().charges.retrieve(chargeId);
    return typeof ch.payment_intent === "string" ? prisma.order.findFirst({ where: { stripePaymentIntentId: ch.payment_intent } }) : null;
  };
  if (event.type === "charge.dispute.created") {
    const o = await chargeOrder((event.data.object as Stripe.Dispute).charge);
    if (o) await flag(o.id, "high", "Customer opened a payment dispute (chargeback). Respond with evidence in the Stripe Dashboard before the deadline");
  }
  if (event.type === "radar.early_fraud_warning.created") {
    const o = await chargeOrder((event.data.object as Stripe.Radar.EarlyFraudWarning).charge);
    if (o) await flag(o.id, "high", "The card network reported this payment as fraud (early fraud warning). Consider refunding to avoid a dispute fee");
  }
  if (event.type === "review.opened") {
    const o = await prisma.order.findFirst({ where: { stripePaymentIntentId: typeof (event.data.object as Stripe.Review).payment_intent === "string" ? ((event.data.object as Stripe.Review).payment_intent as string) : "-" } });
    if (o) await flag(o.id, "medium", "Stripe Radar opened a manual review");
  }
  res.json({ received: true });
}

export const webhookBody = raw({ type: "application/json" });


// After the order is paid: screen for fraud and record the sale with Stripe Tax. Never throws.
async function afterPaid(orderId: string, paymentIntentId: string | null) {
  const o = await prisma.order.findUnique({ where: { id: orderId } });
  if (!o) return;
  await screenOrder(orderId, paymentIntentId);
  await recordTax(o.taxCalcId, o.number);
}

// Cart reminder link: returns the items so the cart can be refilled. Only while the order is unpaid; the token is 256-bit random.
storeRouter.get("/recover/:token", async (req, res) => {
  const c = await recoverCart(req.params.token);
  if (!c) return void res.status(404).json({ error: "This cart link has expired" });
  res.json(c);
});

// Unsubscribe from cart reminders. GET = link in the email, POST = one-click from the mail app (List-Unsubscribe-Post).
const unsubscribe = async (req: Request, res: Response) => {
  const c = String(req.query.c ?? ""), t = String(req.query.t ?? "");
  if (!c || !validUnsubscribe(c, t)) return void res.status(400).type("html").send("<p>This unsubscribe link is not valid.</p>");
  await prisma.customer.updateMany({ where: { id: c }, data: { acceptsEmail: false } });
  res.type("html").send(`<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><body style="font-family:system-ui;max-width:480px;margin:15vh auto;padding:0 20px"><h2>You're unsubscribed</h2><p>We won't send you cart reminders any more. Order confirmations still arrive when you buy something.</p>`);
};
storeRouter.get("/unsubscribe", unsubscribe);
storeRouter.post("/unsubscribe", unsubscribe);
