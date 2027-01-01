import { verifyCart } from "../basket.js";
import { referralOffer, reserveReferral } from "../referrals.js";
import { customerFrom } from "./account.js";
import { deviceKey, ownerKey, savedStore } from "../savedCarts.js";
import { Router, raw } from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import { restockInput } from "../restock.js";
import { geoOf, deviceOf, localCountry } from "../geo.js";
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
import { activeLocationsForMarket, canSell, shouldDecrement, takeStock, onHand, onHandAtLocation, reservedUnits, allocateSale, marketOfLocation } from "../stock.js";
import { stripe } from "../stripe.js";
import { auditOrder } from "../audit.js";
import { createCheckoutSession } from "../checkout.js";
import { imageUrls } from "../storage.js";
import { sendOrderConfirmation } from "../orderEmails.js";
import { festivalPageHandles, publicFestivalPage } from "../festivalPages.js";
import { loadPrefs } from "./onlineStore.js";
import { loadProductListingSettings } from "../productListingSettings.js";
import { loadProductDetailSettings } from "../productDetailSettings.js";
import { loadProductFilters } from "../productFilters.js";
import { loadStorefrontAppearance } from "../storefrontAppearance.js";
import { locationPriceMap, publicLocationPrices, type PublicLocationPrice } from "../locationPrices.js";
import { findLocationCode } from "../locationCodes.js";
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

import { getSetting } from "../appSettings.js";
import { prebookAmounts } from "../prebook.js";

async function prebookConfig(market: { code: string; id: string }) {
  const rules = (await getSetting("prebook")).rules.filter(r => r.market === market.code);
  const stores = rules.length ? await activeLocationsForMarket(prisma, market.id) : [];
  return { rules, fallback: stores.length === 1 ? stores[0].id : undefined };
}

// Public storefront API: catalog, quote, checkout. Plus Stripe webhook.
export const storeRouter = Router();

const bad = (msg: string, status = 400) => Object.assign(new Error(msg), { status });

storeRouter.get("/prebook/:code", async (req, res) => {
  const market = await prisma.market.findFirst({ where: { code: req.params.code.toUpperCase(), active: true } });
  if (!market) throw bad("Unknown market", 404);
  res.set("Cache-Control", "no-store").json(await prebookConfig(market));
});

// Use the same offline IP lookup as reports. Never cache a visitor's location.
if (process.env.NODE_ENV !== "production") {
  storeRouter.post("/local-country", (req,res) => {
    res.set("Cache-Control","private, no-store").json({country:localCountry(req.body?.ip)});
  });
}

storeRouter.get("/visitor-country", (req,res) => {
  res.set("Cache-Control", "private, no-store").json({ country: geoOf(req).country });
});

storeRouter.get("/markets", async (_req, res) => {
  const markets = await prisma.market.findMany({ where: { active: true }, include: { shippingRates: true, regions: { orderBy: { name: "asc" } } } });
  res.json(markets.map((m) => ({ ...m, countries: parseJson<string[]>(m.countries, []) })));
});

// Store name, announcement, menus: one call for the storefront layout.
storeRouter.get("/site", async (_req, res) => res.json(await loadPrefs()));
storeRouter.get("/appearance", async (_req, res) => {
  res.set("Cache-Control", "no-store").json(await loadStorefrontAppearance());
});
storeRouter.get("/product-listing", async (_req, res) => res.json(await loadProductListingSettings()));
storeRouter.get("/product-filters", async (_req, res) => res.json(await loadProductFilters()));
storeRouter.get("/product-detail", async (_req, res) => res.json(await loadProductDetailSettings()));

// QR / barcode landing: SKU or barcode -> the product page (variant highlighted) in the requested market, else the first market selling it.
storeRouter.get("/lookup/:code", async (req, res) => {
  const code = req.params.code.trim().slice(0, 64);
  const located = code ? await findLocationCode(code) : null;
  const v = code ? await prisma.variant.findFirst({
    where: {
      ...(located ? { id: located.variantId } : { OR: [{ sku: code }, { barcode: code }, { levels: { some: { OR: [{ sku: code }, { barcode: code }] } } }] }),
      qrActive: true,
      product: { status: "active" },
    },
    include: { product: { include: { markets: { include: { market: true } } } } },
  }) : null;
  const markets = v?.product.markets.map((m) => m.market).filter((m) => m.active) ?? [];
  const wanted = String(req.query.market ?? "").toUpperCase();
  const m = located ? markets.find((entry) => entry.id === located.marketId) : markets.find((entry) => entry.code === wanted) ?? markets[0];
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
    status: o.status, received: o.manualPaidAmount, paymentStatus: o.paymentStatus, inStore: o.channel === "in_store",
    items: o.items.map((i) => ({ title: i.title, quantity: i.quantity })),
    carrier: o.carrier, trackingNumber: o.trackingNumber, trackingUrl: o.trackingUrl && /^https:\/\//.test(o.trackingUrl) ? o.trackingUrl : null, shippedAt: o.shippedAt,
  });
});

// Visitor tracking beacon (doc §8): anonymous events. The IP is only used to look up country/city (offline) and the user agent only to tell mobile from desktop; neither is stored.
const trackInput = z.object({
  sid: z.string().regex(/^[a-z0-9]{8,40}$/i),
  type: z.enum(["page_view", "view_item", "add_to_cart", "begin_checkout", "purchase", "page_leave", "wishlist_add"]),
  path: z.string().max(300).startsWith("/"),
  title: z.string().max(190).default(""),
  market: z.string().max(8).default(""),
  source: z.string().max(100).default("direct"),
  medium: z.string().max(100).default(""),
  campaign: z.string().max(100).default(""),
  seconds: z.number().int().min(0).max(4 * 3600).optional(),
  variant: z.string().max(40).optional(), // add_to_cart: the variant added
  pid: z.string().max(40).optional(), // wishlist_add: the product
  qty: z.number().int().min(1).max(999).optional(),
});
const handleCache = new Map<string, { id: string; at: number }>();
async function productIdFor(x: z.infer<typeof trackInput>, path: string) {
  if (x.pid) return x.pid;
  if (x.variant) return (await prisma.variant.findUnique({ where: { id: x.variant }, select: { productId: true } }))?.productId ?? "";
  if (x.type === "view_item") {
    const handle = path.match(/\/products\/([^/]+)$/)?.[1];
    if (!handle) return "";
    const hit = handleCache.get(handle);
    if (hit && Date.now() - hit.at < 5 * 60_000) return hit.id;
    const id = (await prisma.product.findUnique({ where: { handle }, select: { id: true } }))?.id ?? "";
    handleCache.set(handle, { id, at: Date.now() });
    return id;
  }
  return "";
}
storeRouter.post("/track", async (req, res) => {
  const d = trackInput.safeParse(req.body);
  if (d.success) {
    const x = d.data;
    // keep the path only (query strings can carry emails or tokens)
    const path = x.path.split(/[?#]/)[0];
    const geo = x.type === "page_leave" ? { country: "", region: "", city: "", lat: null, lng: null } : geoOf(req);
    const productId = await productIdFor(x, path).catch(() => "");
    await prisma.trackEvent.create({ data: { sessionId: x.sid, type: x.type, path, title: x.title, market: x.market.toUpperCase(), source: x.source.toLowerCase(), medium: x.medium.toLowerCase(), campaign: x.campaign.toLowerCase(), durationSec: x.seconds ?? null, ...geo, device: deviceOf(req), productId, qty: x.qty ?? null } }).catch(() => {});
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

storeRouter.get("/restock/:code/locations", async (req, res) => {
  const market = await prisma.market.findFirst({ where: { code: req.params.code.toUpperCase(), active: true } });
  if (!market) throw bad("Unknown market", 404);
  res.json(await activeLocationsForMarket(prisma, market.id));
});

storeRouter.post("/restock", rateLimit({ windowMs: 15 * 60_000, max: 15 }), async (req, res) => {
  const parsed = restockInput.safeParse(req.body);
  if (!parsed.success) throw bad("Enter a valid email and phone number with 7 to 15 digits.");
  const d = parsed.data;
  const market = await prisma.market.findFirst({ where: { code: d.market, active: true } });
  if (!market) throw bad("Unknown market", 404);
  const stores = await activeLocationsForMarket(prisma, market.id);
  const store = d.locationId ? stores.find(s => s.id === d.locationId) : stores.length === 1 ? stores[0] : undefined;
  if (!store && (d.locationId || stores.length)) throw bad("Select an available location in this market.");
  const variant = await prisma.variant.findFirst({
    where: { id: d.variantId, product: catalogQuery(market.id) },
    include: { product: true },
  });
  if (!variant) throw bad("This product is no longer listed.", 404);
  const productName = variant.title && !/^default( title)?$/i.test(variant.title)
    ? variant.product.title + " — " + variant.title : variant.product.title;
  const [stock] = await cartStock(prisma, market.id, [{
    variantId: variant.id, title: productName, quantity: 1, pricingLocationId: store?.id, pricingLocationName: store?.name,
    limited: variant.product.trackInventory && !variant.product.continueSelling,
  }]);
  if (stock.ok) throw bad("This item is available again. Refresh the product page to order.", 409);
  const { country, region, city } = geoOf(req);
  await prisma.restockRequest.create({ data: {
    productName, variantId: variant.id, email: d.email, phone: d.phone, market: market.code,
    locationId: store?.id, locationName: store?.name, country, region, city,
  } });
  res.status(201).json({ ok: true });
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

type PublicStockLocation = { id: string; name: string };

async function collectionStockLocations(marketId: string, variantIds: string[]) {
  const available = new Map<string, PublicStockLocation[]>();
  if (!variantIds.length) return available;
  const stores = await activeLocationsForMarket(prisma, marketId);
  if (!stores.length) return available;
  const byId = new Map(stores.map((store) => [store.id, store]));
  for (let start = 0; start < variantIds.length; start += 1000) {
    const rows = await prisma.locationStock.findMany({
      where: { variantId: { in: variantIds.slice(start, start + 1000) }, locationId: { in: [...byId.keys()] }, quantity: { gt: 0 } },
      select: { variantId: true, locationId: true },
    });
    for (const row of rows) {
      const location = byId.get(row.locationId);
      if (!location) continue;
      const locations = available.get(row.variantId) ?? [];
      locations.push(location);
      available.set(row.variantId, locations);
    }
  }
  return available;
}

const publicProduct = (
  p: { isGiftCard?: boolean; trackInventory?: boolean; continueSelling?: boolean; seoTitle?: string; seoDescription?: string | null; images?: { id: string; alt: string }[]; markets?: { regions: string | null }[]; id: string; handle: string; title: string; description: string; tags: string; variants: { id: string; title: string; options: string; sku?: string | null; barcode?: string | null; inventory: number; levels?: { quantity: number }[]; imageId?: string | null; prices: { amount: number; compareAt: number | null }[] }[] },
  currency: string,
  locationPrices?: Map<string, PublicLocationPrice[]>,
  stockLocations?: Map<string, PublicStockLocation[]>,
) => ({
  id: p.id,
  isGiftCard: p.isGiftCard,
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
    inStorePrices: v.prices.length ? locationPrices?.get(v.id) : undefined,
    stockLocations: stockLocations?.get(v.id),
    compareAt: v.prices[0]?.compareAt ?? null,
  })),
});

async function publicListings(products: Parameters<typeof publicProduct>[0][], market: { id: string; currency: string }) {
  const locationPrices = await publicLocationPrices(market.id, products);
  return products.map((product) => publicProduct(product, market.currency, locationPrices));
}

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
  res.json(await publicListings(products, market));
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
  const ordered = [...new Set(ids)].flatMap((id) => {
    const product = byId.get(id);
    return product ? [product] : [];
  });
  res.json(await publicListings(ordered, market));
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
  const [prices, stock] = await Promise.all([
    publicLocationPrices(market.id, products),
    collectionStockLocations(market.id, products.flatMap((product) =>
      product.physical && !product.isGiftCard ? product.variants.filter((variant) => variant.prices.length).map(({ id }) => id) : [],
    )),
  ]);
  res.json({ ...c.collection, descriptionHtml, testimonialEmbeds, products: products.map((product) => publicProduct(product, market.currency, prices, stock)) });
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
    products: await publicListings(products.filter((p) => ids.has(p.id)), market),
    matches: matches.map(({ productId, variantId }) => ({ productId, variantId })),
  });
});

storeRouter.get("/markets/:code/products/:handle", async (req, res) => {
  const market = await prisma.market.findFirst({ where: { code: req.params.code, active: true } });
  const product =
    market &&
    (await prisma.product.findFirst({
      where: { ...catalogQuery(market.id), handle: req.params.handle },
      include: {
        images: { orderBy: { position: "asc" } },
        markets: { where: { marketId: market.id } },
        variants: { include: {
          prices: { where: { marketId: market.id } },
          levels: { where: { marketId: market.id } },
          marketPackaging: { where: {
            marketId: market.id,
            OR: [{ lengthIn: { not: null } }, { weightG: { not: null } }],
          } },
        } },
      },
    }));
  if (!market || !product) return void res.status(404).json({ error: "not found" });
  const { html: descriptionHtml, testimonialEmbeds } = await expandTestimonialShortcodes(await expandFaqShortcodes(product.description));
  const detail = publicProduct(product, market.currency, await publicLocationPrices(market.id, [product], product.physical && !product.isGiftCard));
  res.json({
    ...detail,
    descriptionHtml,
    testimonialEmbeds,
    variants: detail.variants.map((variant, index) => {
      if (!product.physical || product.isGiftCard) return variant;
      const { packageLengthIn, packageWidthIn, packageHeightIn, packageWeightG, showPackaging, marketPackaging } = product.variants[index];
      const { showOnStorefront, lengthIn, widthIn, heightIn, weightG } = marketPackaging[0] ?? {
        showOnStorefront: showPackaging,
        lengthIn: packageLengthIn,
        widthIn: packageWidthIn,
        heightIn: packageHeightIn,
        weightG: packageWeightG,
      };
      return showOnStorefront ? { ...variant, packaging: { lengthIn, widthIn, heightIn, weightG } } : variant;
    }),
  });
});

const pricingLocationIdInput = z.string().min(1).max(100).optional();
const cartInput = z.object({
  marketCode: z.string(),
  items: z.array(z.object({
    variantId: z.string(), quantity: z.number().int().min(1).max(99),
    pricingLocationId: pricingLocationIdInput, inheritedLocation: z.boolean().optional(),
  })).min(1),
  pricingLocationId: pricingLocationIdInput,
  shippingRateId: z.string().optional(),
  region: z.string().max(8).optional(), // province/state code, drives tax
  giftCardCode: z.string().trim().max(40).optional(),
  discountCode: z.string().trim().max(40).optional(),
  consent: z.boolean().optional(), // shopper accepted marketing cookies (allows the server-side Meta purchase event)
  // when known, lets Stripe Tax (if switched on) work out the tax for the destination
  address: z.object({ country: z.string().length(2), postcode: z.string().max(20), line1: z.string().max(200).optional(), city: z.string().max(100).optional(), region: z.string().max(8).optional() }).optional(),
});

type StockRequest = {
  variantId: string; title: string; quantity: number; pricingLocationId?: string;
  pricingLocationName?: string; limited: boolean;
};

async function cartStock(db: Prisma.TransactionClient, marketId: string, items: StockRequest[]) {
  const marketStock = new Map<string, number>();
  const locationStock = new Map<string, number>();
  const scopedKey = (item: StockRequest) => item.pricingLocationName && item.pricingLocationId
    ? JSON.stringify([item.variantId, item.pricingLocationId]) : undefined;
  const granted = new Map<StockRequest, number>();

  // Allocate the location-specific lines first so market-wide lines use the remaining stock.
  const ordered = [...items].sort((a, b) => Number(!!scopedKey(b)) - Number(!!scopedKey(a)));
  for (const item of ordered) {
    if (!item.limited) continue;
    const { variantId, pricingLocationId } = item;
    const available = marketStock.get(variantId)
      ?? Math.max(0, (await onHand(db, variantId, marketId)) - (await reservedUnits(db, variantId, marketId)));
    const key = scopedKey(item);
    const local = key && pricingLocationId
      ? locationStock.get(key) ?? Math.max(0, (await onHandAtLocation(db, variantId, pricingLocationId)) - (await reservedUnits(db, variantId, marketId, pricingLocationId)))
      : available;
    const quantity = Math.min(item.quantity, available, local);
    granted.set(item, quantity);
    marketStock.set(variantId, available - quantity);
    if (key) locationStock.set(key, local - quantity);
  }

  return items.map((item) => {
    const key = scopedKey(item);
    const remaining = marketStock.get(item.variantId) ?? 0;
    const quantity = granted.get(item) ?? 0;
    const available = item.limited ? quantity + Math.min(remaining, key ? (locationStock.get(key) ?? 0) : remaining) : null;
    return {
      variantId: item.variantId, pricingLocationId: item.pricingLocationId, pricingLocationName: item.pricingLocationName,
      title: item.title, requested: item.quantity, available, ok: available === null || quantity >= item.quantity,
    };
  });
}

// 409 with a customer-friendly message for the first cart line that can't be fulfilled.
function stockProblem(stock: Awaited<ReturnType<typeof cartStock>>) {
  const s = stock.find((x) => !x.ok);
  if (!s) return;
  const location = s.pricingLocationName ? ` at ${s.pricingLocationName}` : "";
  throw bad(s.available ? `Only ${s.available} of ${s.title} available${location}. Update your cart.`
    : `${s.title} is sold out${location}. Remove it from your cart.`, 409);
}

// Server-side pricing: never trust client prices.
async function priceCart(d: z.infer<typeof cartInput>, buyerId?: string) {
  const market = await prisma.market.findFirst({ where: { code: d.marketCode, active: true }, include: { shippingRates: true, regions: true } });
  if (!market) throw bad("unknown market");
  const items = d.items.map((item) => ({ ...item, pricingLocationId: item.pricingLocationId ?? d.pricingLocationId }));
  const locationIds = [...new Set(items.flatMap((item) => item.pricingLocationId ? [item.pricingLocationId] : []))];
  const locations = locationIds.length ? await prisma.location.findMany({
    where: { id: { in: locationIds }, active: true },
    select: { id: true, name: true, country: true, marketId: true },
  }) : [];
  if (locations.length !== locationIds.length
    || (await Promise.all(locations.map((location) => marketOfLocation(prisma, location)))).some((id) => id !== market.id))
    throw bad("A pricing location is no longer available in your market.", 409);
  const locationById = new Map(locations.map((location) => [location.id, location]));
  const requested = new Map<string, number>();
  for (const item of items) requested.set(item.variantId, (requested.get(item.variantId) ?? 0) + item.quantity);
  const locationPrices = await locationPriceMap(market.id, locationIds, [...requested.keys()]);
  const region = d.region?.toUpperCase();
  if (region && market.regions.length && !market.regions.some((r) => r.code === region)) throw bad(`unknown region ${region}`);
  const lines = [];
  const images: Record<string, string> = {}; // variantId -> thumbnail for the cart
  const units: { productId: string; unitPrice: number; quantity: number }[] = []; // for buy-X-get-Y codes
  const stockRequests: StockRequest[] = [];
  for (const it of items) {
    const v = await prisma.variant.findUnique({
      where: { id: it.variantId },
      include: { product: { include: { markets: true, images: { orderBy: { position: "asc" }, take: 1, select: { id: true } } } }, prices: { where: { marketId: market.id } } },
    });
    if (!v || v.product.status !== "active" || !v.product.markets.some((m) => m.marketId === market.id) || !v.prices[0])
      throw bad(`item not available in ${market.name}`);
    const sold = parseJson<string[]>(v.product.markets.find((m) => m.marketId === market.id)?.regions ?? "[]", []);
    if (region && sold.length && !sold.includes(region)) throw bad(`${v.product.title} is not available in ${market.regions.find((r) => r.code === region)?.name ?? region}`);
    const title = v.title === "Default" ? v.product.title : `${v.product.title} — ${v.title}`;
    const img = v.imageId ?? v.product.images[0]?.id;
    if (img) images[v.id] = imageUrls(img).thumbUrl;
    const override = it.pricingLocationId ? locationPrices.get(v.id)?.[it.pricingLocationId] : undefined;
    const unitPrice = override ?? v.prices[0].amount;
    // Older carts stored one location for every item. Keep any saved override without labeling unrelated items.
    const pricingLocationName = it.pricingLocationId && (!it.inheritedLocation || override != null)
      ? locationById.get(it.pricingLocationId)?.name : undefined;
    stockRequests.push({ variantId: v.id, title, quantity: it.quantity, pricingLocationId: it.pricingLocationId, pricingLocationName,
      limited: v.product.trackInventory && !v.product.continueSelling });
    units.push({ productId: v.productId, unitPrice, quantity: it.quantity });
    lines.push({
      variantId: v.id,
      title,
      quantity: it.quantity,
      unitPrice,
      pricingLocationId: it.pricingLocationId,
      pricingLocationName,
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
  const referral = buyerId && !dc && !d.giftCardCode && !lines.some(line => line.giftCard)
    ? await referralOffer(buyerId, subtotal, market.currency) : null;
  const discount = dc?.amount ?? referral?.amount ?? 0;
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
  const stock = await cartStock(prisma, market.id, stockRequests);
  const config = await prebookConfig(market);
  const booking = prebookAmounts(total, lines, config.rules, config.fallback);
  return { ...booking, market, pricingLocation: d.pricingLocationId ? locationById.get(d.pricingLocationId) : undefined, requested, region, taxRateBps, lines, images, stock, stockRequests, dc, referral, discount, subtotal, tax, shipping, shippingRate: ship.rate, total, taxCalcId, freeShippingRemaining };
}

storeRouter.use(savedStore);
storeRouter.post("/saved-cart", rateLimit({ windowMs: 60000, max: 60 }), async (req, res) => {
  const d = z.object({
    marketCode: z.string().toUpperCase().min(1).max(32), key: deviceKey,
    items: z.array(cartInput.shape.items.element).max(100),
    contact: z.object({
      name: z.string().trim().max(80).default(""),
      email: z.string().trim().email().toLowerCase().max(254).optional(),
      phone: z.string().regex(/^\+[1-9]\d{7,14}$/).optional(),
    }).refine(c => !!(c.email || c.phone)).optional(),
  }).parse(req.body);
  const owner = ownerKey(d.marketCode, d.key);
  if (!d.items.length) {
    await prisma.savedCart.deleteMany({ where: { owner } });
    return void res.json({ saved: false });
  }
  const customer = await customerFrom(req);
  const previous = await prisma.savedCart.findUnique({ where: { owner } });
  const guest = d.contact ?? (previous && !previous.customerId ? previous : null);
  if (!customer && !guest) return void res.json({ prompt: true });
  const email = customer ? (customer.acceptsEmail ? customer.email : null) : guest?.email ?? null;
  const phone = customer ? (customer.acceptsWhatsapp ? customer.phone : null) : guest?.phone ?? null;
  const q = await priceCart(d);
  const items = q.lines.map(i => ({
    variantId: i.variantId, title: i.title, quantity: i.quantity, unitPrice: i.unitPrice,
    image: q.images[i.variantId], pricingLocation: i.pricingLocationId ? { id: i.pricingLocationId, name: i.pricingLocationName || "" } : undefined,
  }));
  const locations = new Set(q.lines.map(i => i.pricingLocationId));
  const data = { market: q.market.code, customerId: customer?.id ?? null, currency: q.market.currency,
    locationId: locations.size === 1 ? q.lines[0].pricingLocationId ?? null : null,
    name: customer?.name ?? guest?.name ?? "", email, phone, items: JSON.stringify(items), updatedAt: new Date() };
  await prisma.savedCart.upsert({ where: { owner }, create: { owner, ...data }, update: {
    ...data, ...(previous?.customerId !== data.customerId ? { emailAt: null, whatsappAt: null } : {}),
  } });
  res.json({ saved: true });
});

// Gift card for this cart, or null. Gift cards can't pay for gift cards (keeps card-to-card laundering and fee dodging out).
const codeMisses = new Map<string, { n: number; until: number }>();
async function giftCardFor(q: Awaited<ReturnType<typeof priceCart>>, code?: string, ip = "?") {
  if (!code) return null;
  const m = codeMisses.get(ip);
  if (m && m.until > Date.now() && m.n >= 8) throw Object.assign(new Error("Too many wrong gift card codes. Try again in 15 minutes."), { status: 429 });
  if (q.dueNow < q.total) throw bad("Gift card payments cannot be combined with a prebook deposit.");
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
  const q = await priceCart(d, (await customerFrom(req))?.id);
  const gc = await giftCardFor(q, d.giftCardCode, req.ip);
  res.json({ referral: !!q.referral, pricingLocation: q.pricingLocation ? { id: q.pricingLocation.id, name: q.pricingLocation.name } : null, images: q.images, discount: q.discount, discountCode: q.dc?.code ?? null, discountLabel: q.dc?.label ?? null, stock: q.stock, currency: q.market.currency, taxInclusive: q.market.taxInclusive, taxRateBps: q.taxRateBps, region: q.region ?? null, taxSource: q.taxCalcId ? "stripe" : "market", freeShippingRemaining: q.freeShippingRemaining, lines: q.lines, subtotal: q.subtotal, tax: q.tax, taxBreakdown: parseJson<{ name: string; amount: number }[]>(taxBreakdownFor(q.market, q.region, q.tax) ?? "[]", []), shipping: q.shipping, total: q.total, giftCardApplied: gc?.applied ?? 0, prebookRates: q.rates, amountDue: q.dueNow - (gc?.applied ?? 0), giftCardBalance: gc?.card.balance ?? null });
});

storeRouter.post("/checkout", async (req, res) => {
  const d = cartInput
    .extend({
      email: z.string().email(),
      name: z.string().min(1),
      phone: z.string().optional(),
      marketing: z.boolean().optional(), // ticked "email me reminders"
      savedCartKey: deviceKey.optional(),
      expectedAmountDue: z.number().int().nonnegative().optional(),
      embedded: z.boolean().optional(), // pay on our page with Stripe's secure card fields instead of redirecting
      address: z.object({ line1: z.string().default(""), line2: z.string().optional(), city: z.string().default(""), region: z.string().optional(), postcode: z.string().default(""), country: z.string().length(2) }), // no delivery: only country (+ province for tax) is needed
    })
    .parse(req.body);
  const buyer = await customerFrom(req);
  await verifyCart(req,buyer?.id,res.locals.access,d.marketCode,d.items);
  const q = await priceCart({ ...d, region: d.address.region }, buyer?.id);
  if (q.referral && d.email.trim().toLowerCase() !== buyer?.email?.toLowerCase())
    throw bad("Use your signed-in email for the referral discount.");
  if (q.referral && d.embedded) throw bad("Use Stripe checkout for this referral.");
  const deposit = q.dueNow < q.total;
  if (deposit && q.lines.some(l => l.giftCard)) throw bad("Please purchase gift cards separately from prebook items.");
  if (deposit && q.dueNow < 50) throw bad("The deposit is too small for online payment. Add an item to continue.");
  stockProblem(q.stock); // stop before any order or payment exists
  const physicalLines = q.lines.filter((line) => line.physical);
  const selectedLocations = new Map<string, string>();
  for (const { pricingLocationId, pricingLocationName } of physicalLines) {
    if (pricingLocationId && pricingLocationName) selectedLocations.set(pricingLocationId, pricingLocationName);
  }
  let pickupLocation: { id: string; name: string } | undefined;
  if (selectedLocations.size === 1) {
    const [[id, name]] = selectedLocations;
    pickupLocation = { id, name };
  } else if (selectedLocations.size === 0 && physicalLines.length) {
    const locations = await activeLocationsForMarket(prisma, q.market.id);
    if (locations.length === 1) pickupLocation = locations[0];
  }
  if (q.market.regions.length && !q.region) throw bad("select your province/state");
  if (!JSON.parse(q.market.countries).includes(d.address.country)) throw bad(`${q.market.name} market does not ship to ${d.address.country}`);
  // card-testing / spam guard: a few unpaid checkouts per email per hour is plenty
  const stuck = await prisma.order.count({ where: { customer: { email: d.email }, paymentStatus: "pending", manualPaidAmount: 0, status: "open", createdAt: { gt: new Date(Date.now() - 3600_000) } } });
  if (stuck >= 5) throw Object.assign(new Error("Too many unfinished checkouts for this email. Please finish one, or try again later."), { status: 429 });
  const gc = await giftCardFor(q, d.giftCardCode, req.ip);
  const applied = gc?.applied ?? 0;
  if (d.expectedAmountDue !== undefined && d.expectedAmountDue !== q.dueNow - applied)
    throw bad("The cart total changed. Review the updated total before paying.", 409);
  const covered = !!gc && applied === q.total; // (can only happen when shipping is free or the cart is items only) // the gift card pays everything: no Stripe session needed

  if (q.discount > 0 && q.dueNow - applied > 0 && q.dueNow - applied < 50) throw bad("The total after the discount is too small to pay online. Remove the code or add an item.");
  const order = await prisma.$transaction(async (tx) => {
    if (q.dc) await takeUse(tx, q.dc.record.id); // one use of the code, taken atomically with the order
    // Last-unit protection: lock the variants, then count on-hand minus what other unpaid checkouts hold. Two buyers of the
    // last unit queue on the lock; the second sees it reserved and is turned away before any payment is created.
    const ids = [...q.requested.keys()].sort();
    await tx.$queryRaw(Prisma.sql`SELECT id FROM Variant WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`);
    const limits = new Map<string, boolean>();
    for (const variantId of ids) {
      const v = await tx.variant.findUnique({ where: { id: variantId }, select: { product: { select: { trackInventory: true, continueSelling: true } } } });
      if (!v) throw bad("item no longer available", 409);
      limits.set(variantId, v.product.trackInventory && !v.product.continueSelling);
    }
    stockProblem(await cartStock(tx, q.market.id, q.stockRequests.map((line) => ({ ...line, limited: limits.get(line.variantId) ?? line.limited }))));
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
        ...(pickupLocation && { locationId: pickupLocation.id, locationName: pickupLocation.name }),
        currency: q.market.currency,
        subtotal: q.subtotal,
        tax: q.tax,
        taxBreakdown: taxBreakdownFor(q.market, q.region, q.tax),
        metaConsent: !!d.consent,
        shipping: q.shipping,
        total: q.total,
        ...(q.referral ? { discount: q.discount, discountNote: "Refer & Earn" } : {}),
        ...(q.dc ? { discount: q.discount, discountNote: q.dc.label, discountCode: q.dc.code } : {}),
        shippingName: d.name,
        shippingAddress: JSON.stringify(d.address),
        tags: q.prebook ? JSON.stringify(["pre-booking"]) : "[]",
        notes: "",
        items: { create: q.lines.map(({ pricingLocationId, pricingLocationName, ...line }) => ({ ...line, ...(pricingLocationName ? { pricingLocationId, pricingLocationName } : {}) })) },
        taxCalcId: q.taxCalcId,
        ...(applied > 0 ? { giftCardCode: gc!.card.code, giftCardAmount: applied } : {}),
        paymentMethod: covered ? "gift_card" : "stripe",
        ...(covered && { paymentStatus: "paid" }),
      },
    });
    if (q.referral) await reserveReferral(tx, q.referral, customer.id, o.id);
    if (applied > 0) await reserve(tx, gc!.card.id, applied, o.id);
    if (covered) {
      for (const i of [...q.lines].sort((a, b) => Number(!!b.pricingLocationName) - Number(!!a.pricingLocationName))) {
        const v = await tx.variant.findUnique({ where: { id: i.variantId }, include: { product: { select: { trackInventory: true } } } });
        if (v && shouldDecrement(v.product)) {
          await takeStock(tx, i.variantId, i.quantity, o.marketId);
          await allocateSale(tx, i.variantId, i.quantity, q.market.id, i.pricingLocationName ? i.pricingLocationId : o.locationId);
        }
      }
    }
    return o;
  });
  await prisma.savedCart.deleteMany({ where: { OR: [
    { email: d.email }, { customerId: order.customerId! },
    ...(d.savedCartKey ? [{ owner: ownerKey(q.market.code, d.savedCartKey) }] : []),
  ] } }).catch(e => console.error("Could not retire saved cart", e.message));
  if (covered) {
    await auditOrder(undefined, order, "order_gift_card_payment_received");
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
        amount: q.dueNow - applied,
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
      deposit: deposit ? q.dueNow : undefined,
      orderId: order.id,
      orderNumber: order.number,
      marketCode: q.market.code,
      currency: q.market.currency,
      taxInclusive: q.market.taxInclusive,
      taxRateBps: q.taxRateBps,
      lines: q.lines.map((l) => ({ ...l, imageUrl: q.images[l.variantId] ? `${process.env.STOREFRONT_URL}${q.images[l.variantId].replace('-thumb', '')}` : undefined })),
      tax: q.tax,
      discount: q.discount + applied,
      discountNote: q.referral ? "Refer & Earn" : q.discount && applied ? "Discount code + gift card" : q.discount ? `Code ${q.dc?.code}` : applied ? "Gift card" : undefined,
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
export async function settlePaidOrder(orderId: string, paymentIntentId: string | null, received?: number) {
  // Either Stripe event can arrive first. A recorded deposit also prevents a second stock deduction.
  const conflicts: string[] = [];
  const newlyPaid = await prisma.$transaction(async (tx) => {
    const current = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    const funded = (received ?? current.total) + current.giftCardAmount;
    const partial = current.channel === "online" && funded > 0 && funded < current.total;
    const flipped = await tx.order.updateMany({
      where: { id: orderId, paymentStatus: "pending", manualPaidAmount: 0 },
      data: { paymentStatus: partial ? "pending" : "paid", manualPaidAmount: partial ? funded : 0, paymentMethod: "stripe", stripePaymentIntentId: paymentIntentId },
    });
    if (!flipped.count) return false;
    await tx.order.updateMany({ where: { id: orderId, status: "draft" }, data: { status: "open" } });
    // a sale made at the counter is handed over on the spot: nothing to pick, pack or ship
    await tx.order.updateMany({ where: { id: orderId, status: "open", channel: "in_store" }, data: { status: "fulfilled", shippedAt: new Date() } });
    const items = await tx.orderItem.findMany({ where: { orderId } });
    const paidOrder = await tx.order.findUnique({ where: { id: orderId }, select: { marketId: true, locationId: true } });
    let supplier: string | null = null; // the location that supplied most of this order
    for (const i of items.sort((a, b) => Number(!!b.pricingLocationId) - Number(!!a.pricingLocationId))) {
      if (!i.variantId) continue;
      const v = await tx.variant.findUnique({ where: { id: i.variantId }, include: { product: { select: { trackInventory: true, continueSelling: true } } } });
      if (v && shouldDecrement(v.product)) {
        // last-resort check: payment arrived but the units are gone (e.g. checkout older than the reservation window)
        if (paidOrder && !v.product.continueSelling) {
          const short = (await onHand(tx, i.variantId, paidOrder.marketId)) < i.quantity;
          const locationShort = i.pricingLocationId && (await onHandAtLocation(tx, i.variantId, i.pricingLocationId)) < i.quantity;
          if (short || locationShort) conflicts.push(i.pricingLocationName ? `${i.title} at ${i.pricingLocationName}` : i.title);
        }
        await takeStock(tx, i.variantId, i.quantity, paidOrder?.marketId);
        if (paidOrder?.marketId) {
          const suppliedBy = await allocateSale(tx, i.variantId, i.quantity, paidOrder.marketId, i.pricingLocationId ?? paidOrder.locationId);
          supplier ??= suppliedBy;
        }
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
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true, number: true, currency: true, total: true, manualPaidAmount: true } });
    if (order) await auditOrder(undefined, order, "order_online_payment_received", `${((received ?? order.total) / 100).toFixed(2)} ${order.currency}`);
    void sendOrderConfirmation(orderId);
    void issueForPaidOrder(orderId);
    if (!order?.manualPaidAmount) void emitOrder("order.paid", orderId);
    if (!order?.manualPaidAmount) void sendMetaPurchase(orderId);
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
        const draftExpired = await prisma.order.updateMany({ where: { id: orderId, status: "draft", stripeSessionId: s.id }, data: { paymentLinkUrl: null, stripeSessionId: null, paymentExpiredAt: new Date(event.created * 1000) } });
        const expired = await prisma.order.updateMany({ where: { id: orderId, stripeSessionId: s.id, paymentStatus: "pending", manualPaidAmount: 0, status: "open" },
          data: { paymentStatus: "failed", status: "cancelled", paymentExpiredAt: new Date(event.created * 1000), pickupReadyAt: null } });
        if (expired.count) { await releaseForOrder(orderId); await releaseDiscount(orderId); }
        if (expired.count || draftExpired.count) {
          const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true, number: true } });
          if (order) await auditOrder(undefined, order, "order_payment_expired");
        }
      } else if (s.payment_status === "paid" || s.payment_status === "no_payment_required") {
        await settlePaidOrder(orderId, typeof s.payment_intent === "string" ? s.payment_intent : null, s.amount_total ?? undefined);
      }
    }
  }
  // Embedded card form: the PaymentIntent carries the order id. A failed attempt leaves the order pending so the shopper can retry.
  if (event.type === "payment_intent.succeeded") {
    const pi = event.data.object as Stripe.PaymentIntent;
    if (pi.metadata?.orderId) await settlePaidOrder(pi.metadata.orderId, pi.id, pi.amount_received);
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
        if (ch.amount_refunded > o.refundedAmount) {
          await auditOrder(undefined, o, "order_provider_refund_updated", `${(ch.amount_refunded / 100).toFixed(2)} ${o.currency} refunded in total`);
        }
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
