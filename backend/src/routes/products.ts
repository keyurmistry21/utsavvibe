import { Router, raw, text } from "express";
import type { Request } from "express";
import { actor } from "../auth.js";
import { z } from "zod";
import { prisma, parseJson } from "../db.js";
import { processImage } from "../images.js";
import { csvCell } from "../csv.js";
import { normalizeHandle, sanitizeDescription } from "../html.js";
import { importLog, importProduct, keepParsed, parseShopify, readImportLog, takeParsed } from "../shopifyImport.js";
import { adjustStock, logMovement, logPriceChange, marketOfLocation, setLevels, type LevelInput } from "../stock.js";
import { audit } from "../audit.js";
import { requirePerm, scopeCodes } from "../auth.js";
import { imageFiles, imageUrls, removeFiles, saveFile, UPLOAD_DIR } from "../storage.js";
import { copyFile } from "node:fs/promises";
import path from "node:path";

export const productsRouter = Router();

const price = z.object({ amount: z.number().int().min(0), compareAt: z.number().int().min(0).nullable().optional() });

const packageDimension = z.number().min(0.001).max(10_000)
  .refine((value) => Math.round(value * 1000) / 1000 === value, "Use at most 3 decimal places")
  .nullable();
const packagingInput = z.object({
  lengthIn: packageDimension,
  widthIn: packageDimension,
  heightIn: packageDimension,
  weightG: z.number().int().min(1).max(100_000_000).nullable(),
  showOnStorefront: z.boolean(),
}).superRefine(({ lengthIn, widthIn, heightIn, weightG, showOnStorefront }, ctx) => {
  const dimensions = { lengthIn, widthIn, heightIn };
  const hasDimensions = Object.values(dimensions).some((value) => value !== null);
  if (hasDimensions) {
    for (const [field, value] of Object.entries(dimensions)) {
      if (value === null) ctx.addIssue({ code: "custom", path: [field], message: "Enter all three package dimensions" });
    }
  }
  if (showOnStorefront && !hasDimensions && weightG === null) {
    ctx.addIssue({ code: "custom", path: ["weightG"], message: "Enter a package weight or all three dimensions to show packaging on the storefront" });
  }
});

const productInput = z.object({
  title: z.string().min(1),
  handle: z.string().min(1).optional(),
  description: z.string().default(""),
  status: z.enum(["draft", "active", "archived"]).default("draft"),
  vendor: z.string().trim().max(120).default(""),
  productType: z.string().trim().max(120).default(""),
  trackInventory: z.boolean().default(true),
  continueSelling: z.boolean().default(false),
  physical: z.boolean().default(true),
  chargeTax: z.boolean().default(true),
  isGiftCard: z.boolean().default(false), // variants are denominations; paying issues a gift card code
  seoTitle: z.string().trim().max(70).default(""),
  seoDescription: z.string().trim().max(320).default(""),
  tags: z.array(z.string()).default([]),
  notes: z.string().default(""),
  marketIds: z.array(z.string()).min(1, "select at least one market"),
  collectionIds: z.array(z.string()).max(200).optional(), // explicit collection memberships (omitted = leave as is)
  // optional per-market subset of provinces/states; missing or empty = sold across the whole market
  regions: z.record(z.string(), z.array(z.string())).default({}),
  variants: z
    .array(
      z.object({
        id: z.string().optional(),
        title: z.string().default("Default"),
        options: z.record(z.string(), z.string()).default({}),
        sku: z.string().trim().max(64).nullable().optional(),
        inventory: z.number().int().min(0).default(0), // used when no per-location counts are sent
        stock: z.record(z.string(), z.object({ quantity: z.number().int().min(0).max(1_000_000), sku: z.string().trim().max(64).nullable().optional(), barcode: z.string().trim().max(64).nullable().optional() })).optional(), // per market id
        locationStock: z.record(z.string(), z.number().int().min(0).max(1_000_000)).optional(), // quantity at each location (market count = sum of its locations)
        imageId: z.string().nullable().optional(),
        weightG: z.number().int().min(0).default(0),
        packaging: packagingInput.optional(),
        barcode: z.string().trim().max(64).nullable().optional(),
        costPerItem: z.number().int().min(0).nullable().optional(),
        // keyed by marketId
        prices: z.record(z.string(), price),
      }),
    )
    .min(1),
});

// a gift card is a voucher: nothing to ship, nothing to count, and gift cards are not taxed when sold (tax applies when the balance is spent)
const flags = (d: z.infer<typeof productInput>) => ({
  isGiftCard: d.isGiftCard,
  trackInventory: d.isGiftCard ? false : d.trackInventory, continueSelling: d.continueSelling, physical: d.isGiftCard ? false : d.physical, chargeTax: d.isGiftCard ? false : d.chargeTax,
  seoTitle: d.seoTitle, seoDescription: d.seoDescription || null,
});

// Nice URL for a new product: "brass-lamp", then "brass-lamp-2", "brass-lamp-3"…
async function freeHandle(base: string) {
  for (let n = 1; n < 200; n++) {
    const h = n === 1 ? base : `${base}-${n}`;
    if (!(await prisma.product.findUnique({ where: { handle: h }, select: { id: true } }))) return h;
  }
  return `${base}-${Date.now().toString(36)}`;
}

// URL handle must be unique; the product being edited may keep its own.
async function uniqueHandle(handle: string, selfId?: string) {
  if (!handle) throw Object.assign(new Error("URL handle can't be empty"), { status: 400 });
  const other = await prisma.product.findUnique({ where: { handle } });
  if (other && other.id !== selfId) throw Object.assign(new Error(`The URL handle "${handle}" is already used by another product`), { status: 409 });
  return handle;
}

const regionsJson = (d: z.infer<typeof productInput>, marketId: string) => {
  const r = d.regions[marketId];
  return r && r.length ? JSON.stringify(r) : null;
};

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const include = {
  markets: true,
  variants: { include: { prices: true, levels: true } },
  images: { orderBy: { position: "asc" } },
  collections: { select: { collectionId: true } },
} as const;

const shape = (p: any) => ({
  ...p,
  seoDescription: p.seoDescription ?? "",
  images: (p.images ?? []).map((i: any) => ({ id: i.id, alt: i.alt, position: i.position, width: i.width, height: i.height, ...imageUrls(i.id) })),
  tags: parseJson<string[]>(p.tags, []),
  marketIds: p.markets.map((m: any) => m.marketId),
  collectionIds: (p.collections ?? []).map((c: any) => c.collectionId),
  regions: Object.fromEntries(p.markets.map((m: any) => [m.marketId, parseJson<string[]>(m.regions ?? "[]", [])])),
  variants: p.variants.map((v: any) => ({
    ...v,
    options: parseJson(v.options, {}),
    packaging: {
      lengthIn: v.packageLengthIn,
      widthIn: v.packageWidthIn,
      heightIn: v.packageHeightIn,
      weightG: v.packageWeightG,
      showOnStorefront: v.showPackaging,
    },
    stock: Object.fromEntries((v.levels ?? []).map((l: any) => [l.marketId, { quantity: l.quantity, sku: l.sku, barcode: l.barcode }])),
    prices: Object.fromEntries(v.prices.map((x: any) => [x.marketId, { amount: x.amount, compareAt: x.compareAt }])),
  })),
});

// shape() plus how many units each variant has at each location.
async function shapeFull(p: any) {
  const out = shape(p);
  const ids = out.variants.map((v: any) => v.id);
  const rows = await prisma.locationStock.findMany({ where: { variantId: { in: ids } } });
  const locs = await prisma.location.findMany({ where: { active: true }, select: { id: true, marketId: true, country: true } });
  const marketOf = new Map<string, string | null>();
  for (const l of locs) marketOf.set(l.id, await marketOfLocation(prisma, l));
  for (const v of out.variants) {
    const mine = rows.filter((r) => r.variantId === v.id);
    v.locationStock = Object.fromEntries(mine.map((r) => [r.locationId, r.quantity]));
    // units counted for a market but not at any of its locations (they still count as in stock)
    v.unassigned = {} as Record<string, number>;
    for (const [mid, st] of Object.entries(v.stock ?? {}) as [string, { quantity: number }][]) {
      const hasLocs = [...marketOf.values()].includes(mid);
      if (!hasLocs) continue;
      const placed = mine.filter((r) => marketOf.get(r.locationId) === mid).reduce((a, r) => a + r.quantity, 0);
      if (st.quantity > placed) v.unassigned[mid] = st.quantity - placed;
    }
  }
  return out;
}


/**
 * Staff limited to some markets (Users page) may only create or change prices, stock and market selection inside those markets.
 * Anything the form sends for another market is ignored: on edit the stored prices, stock and regions of those markets are kept as they are.
 */
async function confineToMarkets(req: Request, d: z.infer<typeof productInput>, productId?: string) {
  const scope = scopeCodes(req);
  if (!scope) return;
  const deny = (m: string) => Object.assign(new Error(m), { status: 403 });
  const mine = new Set((await prisma.market.findMany({ where: { code: { in: scope } }, select: { id: true } })).map((m) => m.id));
  const asked = d.marketIds.filter((m) => mine.has(m));
  if (!productId) {
    if (asked.length !== d.marketIds.length) throw deny("An admin hasn't given you access to that market.");
    return;
  }
  const had = await prisma.productMarket.findMany({ where: { productId } });
  const locked = had.filter((m) => !mine.has(m.marketId));
  const hadIds = new Set(had.map((m) => m.marketId));
  if (d.marketIds.some((m) => !mine.has(m) && !hadIds.has(m))) throw deny("An admin hasn't given you access to that market.");
  // allowed-market data comes from the form, everything else from the database
  const oldPrices = await prisma.variantPrice.findMany({ where: { variant: { productId } } });
  const oldLevels = await prisma.inventoryLevel.findMany({ where: { variant: { productId } } });
  if (locked.length && d.variants.some((v) => !v.id)) throw deny("This product is also sold in markets you can't work in, so new variants must be added by someone with access to them.");
  d.marketIds = [...asked, ...locked.map((m) => m.marketId)];
  for (const k of Object.keys(d.regions)) if (!mine.has(k)) delete d.regions[k];
  for (const m of locked) d.regions[m.marketId] = parseJson<string[]>(m.regions ?? "[]", []);
  const outside = new Set<string>();
  for (const l of await prisma.location.findMany({ select: { id: true, marketId: true, country: true } })) { const mid = await marketOfLocation(prisma, l); if (!mid || !mine.has(mid)) outside.add(l.id); }
  for (const v of d.variants) {
    for (const k of Object.keys(v.prices)) if (!mine.has(k)) delete v.prices[k];
    for (const m of locked) { const o = oldPrices.find((x) => x.variantId === v.id && x.marketId === m.marketId); if (o) v.prices[m.marketId] = { amount: o.amount, compareAt: o.compareAt }; }
    if (v.stock) {
      for (const k of Object.keys(v.stock)) if (!mine.has(k)) delete v.stock[k];
      for (const m of locked) { const o = oldLevels.find((x) => x.variantId === v.id && x.marketId === m.marketId); if (o) v.stock[m.marketId] = { quantity: o.quantity, sku: o.sku, barcode: o.barcode }; }
    }
    if (v.locationStock) for (const k of Object.keys(v.locationStock)) if (outside.has(k)) delete v.locationStock[k];
  }
}

// Every selected market must have a price for every variant.
function assertPrices(d: z.infer<typeof productInput>) {
  for (const v of d.variants)
    for (const mid of d.marketIds)
      if (!v.prices[mid]) throw Object.assign(new Error(`variant "${v.title}" missing price for market ${mid}`), { status: 400 });
}

function variantData(v: z.infer<typeof productInput>["variants"][number], marketIds: string[]) {
  return {
    title: v.title,
    options: JSON.stringify(v.options),
    sku: v.sku || null,
    inventory: v.stock ? Object.values(v.stock).reduce((a, b) => a + b.quantity, 0) : v.inventory,
    imageId: v.imageId || null,
    weightG: v.weightG,
    ...(v.packaging && {
      packageLengthIn: v.packaging.lengthIn,
      packageWidthIn: v.packaging.widthIn,
      packageHeightIn: v.packaging.heightIn,
      packageWeightG: v.packaging.weightG,
      showPackaging: v.packaging.showOnStorefront,
    }),
    barcode: v.barcode || null,
    costPerItem: v.costPerItem ?? null,
    prices: { create: marketIds.map((marketId) => ({ marketId, ...v.prices[marketId], compareAt: null })) },
  };
}

/**
 * Per-location counts. Sent explicitly -> stored as given. Not sent (import, API) -> the plain quantity goes to the default location.
 * Variant.inventory stays the total, so storefront, feeds and checkout keep working unchanged.
 */
// Explicit assignments are stored separately from automated rule matches.
async function syncCollections(productId: string, ids: string[] | undefined) {
  if (!ids) return;
  await prisma.$transaction(async (tx) => {
    const collections = await tx.collection.findMany({ where: { id: { in: ids } }, select: { id: true } });
    await tx.collectionProduct.deleteMany({ where: { productId, collectionId: { notIn: collections.map((c) => c.id) } } });
    if (collections.length) {
      await tx.collectionProduct.createMany({
        data: collections.map(({ id: collectionId }) => ({ collectionId, productId, position: 9999 })),
        skipDuplicates: true,
      });
    }
  });
}

async function applyStock(d: z.infer<typeof productInput>, productId: string, email = "") {
  const vars = await prisma.variant.findMany({ where: { productId } });
  await prisma.$transaction(async (tx) => {
    for (const v of vars) {
      // a variant created in this request has no id yet: match it by id, then SKU, then its title + options
      const key = (x: { title: string; options: unknown }) => `${x.title}|${typeof x.options === "string" ? x.options : JSON.stringify(x.options)}`;
      const sent = d.variants.find((x) => x.id === v.id) ?? d.variants.find((x) => x.sku && x.sku === v.sku) ?? d.variants.find((x) => !x.id && key(x) === key(v));
      if (!sent) continue;
      const before = new Map((await tx.inventoryLevel.findMany({ where: { variantId: v.id } })).map((l) => [l.marketId, l.quantity]));
      let next: Record<string, LevelInput> | null = null;
      if (sent.stock) next = Object.fromEntries(Object.entries(sent.stock).filter(([id]) => d.marketIds.includes(id)));
      else if (!before.size && d.marketIds[0]) next = { [d.marketIds[0]]: { quantity: sent.inventory } }; // import / API: plain quantity goes to the first market
      if (sent.locationStock && next) {
        // quantities typed per location: each market's count becomes the sum over its locations (markets without a location keep their own count)
        const locs = await tx.location.findMany({ where: { active: true }, select: { id: true, marketId: true, country: true } });
        const sums = new Map<string, number>();
        for (const l of locs) { const q = sent.locationStock[l.id]; const mid = await marketOfLocation(tx, l); if (q !== undefined && mid) sums.set(mid, (sums.get(mid) ?? 0) + q); }
        for (const [mid, sum] of sums) if (next[mid]) next[mid] = { ...next[mid], quantity: sum };
      }
      if (next) {
        await setLevels(tx, v.id, next);
        if (sent.locationStock) for (const [locationId, quantity] of Object.entries(sent.locationStock)) if (await tx.location.findFirst({ where: { id: locationId, active: true }, select: { id: true } })) await tx.locationStock.upsert({ where: { variantId_locationId: { variantId: v.id, locationId } }, create: { variantId: v.id, locationId, quantity }, update: { quantity } });
        for (const mid of new Set([...before.keys(), ...Object.keys(next)])) await logMovement(tx, { variantId: v.id, marketId: mid, delta: (next[mid]?.quantity ?? 0) - (before.get(mid) ?? 0), source: "product", reason: "Edited on the product page", actorEmail: email });
      }
    }
  });
  return (await prisma.product.findUnique({ where: { id: productId }, include }))!;
}

// Codes must be unique across variants and across per-location codes. Friendly 409 wording ("SKU", "barcode") for the form.
async function assertLocationCodes(d: z.infer<typeof productInput>, productId?: string) {
  const seen = new Set<string>();
  for (const v of d.variants) {
    for (const l of Object.values(v.stock ?? {})) {
      for (const [kind, val] of [["SKU", l.sku], ["barcode", l.barcode]] as const) {
        const c = val?.trim();
        if (!c) continue;
        if (seen.has(`${kind}:${c.toLowerCase()}`) || (kind === "SKU" && d.variants.some((x) => x.sku?.trim().toLowerCase() === c.toLowerCase())) || (kind === "barcode" && d.variants.some((x) => x.barcode?.trim() === c))) throw Object.assign(new Error(`The ${kind} ${c} is used twice in this product`), { status: 409 });
        seen.add(`${kind}:${c.toLowerCase()}`);
        const keep = d.variants.map((x) => x.id).filter((x): x is string => !!x);
        const clash = kind === "SKU"
          ? (await prisma.variant.findFirst({ where: { sku: c, ...(productId ? { productId: { not: productId } } : {}) } })) || (await prisma.inventoryLevel.findFirst({ where: { sku: c, variantId: { notIn: keep } } }))
          : (await prisma.variant.findFirst({ where: { barcode: c, ...(productId ? { productId: { not: productId } } : {}) } })) || (await prisma.inventoryLevel.findFirst({ where: { barcode: c, variantId: { notIn: keep } } }));
        if (clash) throw Object.assign(new Error(`The ${kind} ${c} is already used by another product`), { status: 409 });
      }
    }
  }
}

// ---- price list: every variant's price in one market, edited in place (like Shopify's Markets > Catalogs) ----
productsRouter.get("/prices/list", async (req, res) => {
  const marketId = String(req.query.marketId ?? "");
  const q = String(req.query.q ?? "").trim();
  const market = await prisma.market.findUnique({ where: { id: marketId } });
  if (!market) return void res.status(404).json({ error: "market not found" });
  const scope = scopeCodes(req);
  if (scope && !scope.includes(market.code)) return void res.status(403).json({ error: "You cannot work in that market" });
  const products = await prisma.product.findMany({
    where: { status: { not: "archived" }, markets: { some: { marketId } }, ...(q ? { title: { contains: q } } : {}) },
    include: { images: { orderBy: { position: "asc" }, take: 1 }, variants: { include: { prices: { where: { marketId } } } } },
    orderBy: { title: "asc" },
    take: 500,
  });
  res.json({
    market: { id: market.id, code: market.code, currency: market.currency },
    products: products.map((p) => ({
      id: p.id, title: p.title, status: p.status, thumbUrl: p.images[0] ? imageUrls(p.images[0].id).thumbUrl : null,
      variants: p.variants.map((v) => ({ id: v.id, title: v.title, amount: v.prices[0]?.amount ?? null, compareAt: v.prices[0]?.compareAt ?? null })),
    })),
  });
});

// Save many prices at once. Only variants that already have a price row in that market change (a product not sold there is untouched).
productsRouter.put("/prices/list", async (req, res) => {
  const d = z.object({ marketId: z.string(), rows: z.array(z.object({ variantId: z.string(), amount: z.number().int().min(0).max(100_000_000), compareAt: z.number().int().min(0).max(100_000_000).nullable() })).min(1).max(2000) }).parse(req.body);
  const mk = await prisma.market.findUnique({ where: { id: d.marketId } });
  const scope = scopeCodes(req);
  if (!mk) return void res.status(404).json({ error: "market not found" });
  if (scope && !scope.includes(mk.code)) return void res.status(403).json({ error: "You cannot work in that market" });
  let updated = 0;
  await prisma.$transaction(async (tx) => {
    for (const r of d.rows) {
      const old = await tx.variantPrice.findUnique({ where: { variantId_marketId: { variantId: r.variantId, marketId: d.marketId } } });
      const cmp = r.compareAt && r.compareAt > r.amount ? r.compareAt : null;
      const x = await tx.variantPrice.updateMany({ where: { variantId: r.variantId, marketId: d.marketId }, data: { amount: r.amount, compareAt: cmp } });
      updated += x.count;
      if (old) await logPriceChange(tx, { variantId: r.variantId, marketId: d.marketId, oldAmount: old.amount, newAmount: r.amount, oldCompareAt: old.compareAt, newCompareAt: cmp, source: "prices", actorEmail: actor(req).email });
    }
  });
  await audit(req, "prices_bulk_updated", `${updated} prices in market ${d.marketId}`);
  res.json({ updated });
});

// Markets for the stock fields of the product form and the scan screen.
// Stock locations with the market and region (state/province) each one is in, for the product form's stock grid.
productsRouter.get("/stock/locations", async (_req, res) => {
  const locs = await prisma.location.findMany({ where: { active: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] });
  const out = [];
  for (const l of locs) out.push({ id: l.id, name: l.name, marketId: await marketOfLocation(prisma, l), regionCode: l.regionCode });
  res.json(out);
});

productsRouter.get("/stock/markets", async (_req, res) => {
  res.json((await prisma.market.findMany({ where: { active: true }, orderBy: { code: "asc" } })).map((m) => ({ id: m.id, code: m.code, name: m.name })));
});

// Scan: look a code (SKU, barcode, or a /p/<code> QR link) up and add or remove units at one location.
productsRouter.post("/stock/scan", async (req, res) => {
  const d = z.object({ code: z.string().trim().min(1).max(300), marketId: z.string().min(1), delta: z.number().int().min(-10_000).max(10_000).refine((n) => n !== 0, "Enter a quantity") }).parse(req.body);
  const m = d.code.match(/\/p\/([^/?#]+)/);
  const code = m ? decodeURIComponent(m[1]) : d.code;
  const chosen = await prisma.market.findFirst({ where: { id: d.marketId, active: true } });
  if (!chosen) throw Object.assign(new Error("Choose a market"), { status: 400 });
  // a per-market code decides the market itself; a plain variant code uses the market chosen on screen
  const own = await prisma.inventoryLevel.findFirst({ where: { OR: [{ sku: code }, { barcode: code }] }, include: { market: true } });
  const v = await prisma.variant.findFirst({ where: own ? { id: own.variantId } : { OR: [{ sku: code }, { barcode: code }] }, include: { product: { select: { title: true } }, levels: true } });
  if (!v) throw Object.assign(new Error(`No product with the code "${code}"`), { status: 404 });
  const target = own?.market ?? chosen;
  const have = v.levels.find((l) => l.marketId === target.id)?.quantity ?? 0;
  if (have + d.delta < 0) throw Object.assign(new Error(`${target.code} only has ${have} of ${v.product.title}${v.title !== "Default" ? ` (${v.title})` : ""}`), { status: 409 });
  await prisma.$transaction(async (tx) => { await adjustStock(tx, v.id, target.id, d.delta); await logMovement(tx, { variantId: v.id, marketId: target.id, delta: d.delta, source: "scan", reason: "Scanned label", actorEmail: actor(req).email }); });
  res.json({ product: v.product.title, variant: v.title, sku: v.sku, location: target.code, quantity: have + d.delta, total: v.inventory + d.delta });
});

// Switch a variant's printed QR on or off (lost label, withdrawn item). Off = /p/<code> and in-store sales stop resolving it.
productsRouter.put("/variants/:id/qr", async (req, res) => {
  const { active } = z.object({ active: z.boolean() }).parse(req.body);
  const v = await prisma.variant.update({ where: { id: req.params.id }, data: { qrActive: active }, select: { id: true, qrActive: true } }).catch(() => null);
  if (!v) return void res.status(404).json({ error: "not found" });
  res.json(v);
});

productsRouter.get("/", async (req, res) => {
  const { status, tag, q } = req.query as Record<string, string | undefined>;
  const products = await prisma.product.findMany({
    where: { ...(status ? { status } : {}), ...(q ? { title: { contains: q } } : {}), ...(tag ? { tags: { contains: JSON.stringify(tag) } } : {}) },
    include,
    orderBy: { createdAt: "desc" },
  });
  res.json(products.map(shape));
});

// ---- list page (paged), stats, bulk actions, export ----
const listQuery = z.object({
  q: z.string().trim().default(""),
  status: z.enum(["all", "active", "draft", "archived"]).default("all"),
  filter: z.enum(["all", "out_of_stock", "low_stock"]).default("all"),
  sort: z.enum(["updated", "created", "title", "status", "inventory"]).default("updated"),
  dir: z.enum(["asc", "desc"]).default("desc"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  market: z.string().max(8).default(""), // market code: only products sold there
});
const LOW_STOCK = 5;

function productWhere(q: z.infer<typeof listQuery>) {
  const text = q.q;
  return {
    ...(q.market ? { markets: { some: { market: { code: q.market.toUpperCase() } } } } : {}),
    ...(q.status !== "all" ? { status: q.status } : {}),
    ...(text ? { OR: [{ title: { contains: text } }, { vendor: { contains: text } }, { productType: { contains: text } }, { tags: { contains: text } }, { variants: { some: { sku: { contains: text } } } }] } : {}),
    ...(q.filter === "out_of_stock" ? { variants: { none: { inventory: { gt: 0 } } } } : {}),
    ...(q.filter === "low_stock" ? { variants: { some: { inventory: { gt: 0, lte: LOW_STOCK } } } } : {}),
  };
}

const listInclude = {
  images: { orderBy: { position: "asc" as const }, take: 1 },
  variants: { select: { inventory: true, prices: { select: { amount: true, marketId: true } } } },
  markets: { include: { market: { select: { code: true, currency: true } } } },
};

function summarize(p: any) {
  const prices: Record<string, { currency: string; min: number }> = {};
  for (const m of p.markets) {
    const mins = p.variants.flatMap((v: any) => v.prices.filter((x: any) => x.marketId === m.marketId).map((x: any) => x.amount));
    if (mins.length) prices[m.market.code] = { currency: m.market.currency, min: Math.min(...mins) };
  }
  return {
    id: p.id, title: p.title, handle: p.handle, status: p.status, vendor: p.vendor, productType: p.productType,
    tags: parseJson<string[]>(p.tags, []), createdAt: p.createdAt, updatedAt: p.updatedAt,
    thumbUrl: p.images[0] ? imageUrls(p.images[0].id).thumbUrl : null,
    inventory: p.variants.reduce((s: number, v: any) => s + v.inventory, 0),
    variantCount: p.variants.length,
    markets: p.markets.map((m: any) => m.market.code).sort(),
    prices,
  };
}

// Every product id matching the list filters (not just the visible page), so "select all N" can act on all of them.
productsRouter.get("/ids", async (req, res) => {
  const q = listQuery.parse({ ...req.query, limit: 1, offset: 0 });
  const rows = await prisma.product.findMany({ where: productWhere(q), select: { id: true }, take: 5001 });
  res.json({ ids: rows.slice(0, 5000).map((r) => r.id), capped: rows.length > 5000 });
});

productsRouter.get("/list", async (req, res) => {
  const q = listQuery.parse(req.query);
  const where = productWhere(q);
  if (q.sort === "inventory") {
    const [stock, withoutVariants] = await Promise.all([
      prisma.variant.groupBy({ by: ["productId"], where: { product: where }, _sum: { inventory: true } }),
      prisma.product.findMany({ where: { AND: [where, { variants: { none: {} } }] }, select: { id: true } }),
    ]);
    const totals = [
      ...stock.map((row) => ({ id: row.productId, units: row._sum.inventory ?? 0 })),
      ...withoutVariants.map(({ id }) => ({ id, units: 0 })),
    ];
    const sign = q.dir === "asc" ? 1 : -1;
    totals.sort((a, b) => sign * (a.units - b.units || a.id.localeCompare(b.id)));
    const ids = totals.slice(q.offset, q.offset + q.limit).map(({ id }) => id);
    const rows = await prisma.product.findMany({ where: { AND: [where, { id: { in: ids } }] }, include: listInclude });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return void res.json({ items: ids.flatMap((id) => { const row = byId.get(id); return row ? [summarize(row)] : []; }), total: totals.length });
  }
  const fields = { title: "title", created: "createdAt", updated: "updatedAt", status: "status" } as const;
  const orderBy = [{ [fields[q.sort]]: q.dir }, { id: q.dir }];
  const [rows, total] = await Promise.all([
    prisma.product.findMany({ where, orderBy, take: q.limit, skip: q.offset, include: listInclude }),
    prisma.product.count({ where }),
  ]);
  res.json({ items: rows.map(summarize), total });
});

productsRouter.get("/stats", async (req, res) => {
  // counts follow the market picked at the top of the admin
  const m = String(req.query.market ?? "").trim().toUpperCase();
  const base = m ? { markets: { some: { market: { code: m } } } } : {};
  const [total, active, draft, archived, out] = await Promise.all([
    prisma.product.count({ where: base }),
    prisma.product.count({ where: { ...base, status: "active" } }),
    prisma.product.count({ where: { ...base, status: "draft" } }),
    prisma.product.count({ where: { ...base, status: "archived" } }),
    prisma.product.count({ where: { ...base, status: { not: "archived" }, variants: { none: { inventory: { gt: 0 } } } } }),
  ]);
  res.json({ total, active, draft, archived, outOfStock: out });
});

productsRouter.post("/bulk", async (req, res) => {
  const { ids, action } = z.object({ ids: z.array(z.string()).min(1).max(5000), action: z.enum(["activate", "draft", "archive", "delete"]) }).parse(req.body);
  if (action === "delete") requirePerm(req, "products.delete");
  if (action !== "delete") {
    const r = await prisma.product.updateMany({ where: { id: { in: ids } }, data: { status: action === "activate" ? "active" : action === "draft" ? "draft" : "archived" } });
    return void res.json({ updated: r.count, deleted: 0, archived: 0 });
  }
  let deleted = 0, archived = 0;
  for (const id of ids) {
    // products that were ever ordered are archived instead, so order history stays intact
    if (await prisma.orderItem.count({ where: { variant: { productId: id } } })) {
      await prisma.product.update({ where: { id }, data: { status: "archived" } }).catch(() => {});
      archived++;
      continue;
    }
    const imgs = await prisma.productImage.findMany({ where: { productId: id }, select: { id: true } });
    const r = await prisma.product.deleteMany({ where: { id } });
    if (r.count) { deleted++; await removeFiles(imgs.flatMap((i) => imageFiles(i.id))); }
  }
  res.json({ updated: 0, deleted, archived });
});

// Start selling many existing products in another market: prices are copied from a market you already sell in, times a rate, rounded.
// Existing prices in the target market are never changed. A product is skipped when any of its variants has no price in the source market.
productsRouter.post("/bulk-market", async (req, res) => {
  const d = z.object({ ids: z.array(z.string()).min(1).max(5000), marketId: z.string(), fromMarketId: z.string(), rate: z.number().min(0.0001).max(10000) }).parse(req.body);
  if (d.marketId === d.fromMarketId) throw Object.assign(new Error("Pick a different market to copy prices from"), { status: 400 });
  const [to, from] = await Promise.all([prisma.market.findUnique({ where: { id: d.marketId } }), prisma.market.findUnique({ where: { id: d.fromMarketId } })]);
  if (!to || !from) throw Object.assign(new Error("market not found"), { status: 404 });
  const scope = scopeCodes(req);
  if (scope && !scope.includes(to.code)) throw Object.assign(new Error("You cannot work in that market"), { status: 403 });
  let added = 0, already = 0, skipped = 0;
  for (let i = 0; i < d.ids.length; i += 50) {
    const products = await prisma.product.findMany({ where: { id: { in: d.ids.slice(i, i + 50) } }, include: { markets: true, variants: { include: { prices: true } } } });
    for (const p of products) {
      if (p.markets.some((m) => m.marketId === d.marketId)) { already++; continue; }
      const rows = p.variants.map((v) => ({ v, src: v.prices.find((x) => x.marketId === d.fromMarketId) }));
      if (!rows.length || rows.some((r) => !r.src)) { skipped++; continue; }
      await prisma.$transaction([
        prisma.productMarket.create({ data: { productId: p.id, marketId: d.marketId } }),
        prisma.variantPrice.createMany({ data: rows.map(({ v, src }) => ({ variantId: v.id, marketId: d.marketId, amount: Math.round(src!.amount * d.rate), compareAt: src!.compareAt ? Math.round(src!.compareAt * d.rate) : null })), skipDuplicates: true }),
      ]);
      added++;
    }
  }
  await audit(req, "products_added_to_market", `${added} products to ${to.code} from ${from.code} x${d.rate}`);
  res.json({ added, already, skipped });
});

// One row per variant, with a price column for every market.
productsRouter.get("/export", async (req, res) => {
  requirePerm(req, "products.export");
  const ids = String(req.query.ids ?? "").split(",").filter(Boolean);
  const q = listQuery.parse({ ...req.query, limit: 100, offset: 0 });
  const [products, markets] = await Promise.all([
    prisma.product.findMany({ where: ids.length ? { id: { in: ids } } : productWhere(q), orderBy: { createdAt: "asc" }, take: 10000, include: { variants: { include: { prices: true } }, markets: true } }),
    prisma.market.findMany({ orderBy: { code: "asc" } }),
  ]);
  const header = ["Handle", "Title", "Status", "Vendor", "Type", "Tags", "Variant", "Options", "SKU", "Inventory", ...markets.flatMap((m) => [`Price ${m.code} (${m.currency})`]), "Markets", "Notes"];
  const lines = products.flatMap((p) =>
    p.variants.map((v) => {
      const price = (mid: string) => v.prices.find((x) => x.marketId === mid);
      const money = (n?: number | null) => (n == null ? "" : (n / 100).toFixed(2));
      return [p.handle, p.title, p.status, p.vendor, p.productType, parseJson<string[]>(p.tags, []).join(", "), v.title, Object.entries(parseJson<Record<string, string>>(v.options, {})).map(([k, x]) => `${k}=${x}`).join("; "), v.sku, v.inventory, ...markets.flatMap((m) => [money(price(m.id)?.amount)]), p.markets.map((pm) => markets.find((m) => m.id === pm.marketId)?.code).filter(Boolean).join(", "), p.notes].map(csvCell).join(",");
    }),
  );
  res.setHeader("content-type", "text/csv; charset=utf-8");
  res.setHeader("content-disposition", `attachment; filename="products-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send([header.map(csvCell).join(","), ...lines].join("\r\n"));
});

// ---- Shopify CSV import ----
// Step 1: upload the CSV text (preview, nothing is written). Step 2: import in small batches of handles so big catalogs and image downloads don't time out.
const csvBody = text({ type: () => true, limit: "20mb" });
const uid = (req: Request) => String(actor(req)?.id ?? "admin");

productsRouter.post("/import/preview", csvBody, async (req, res) => {
  if (typeof req.body !== "string" || !req.body.trim()) throw Object.assign(new Error("Choose a CSV file first"), { status: 400 });
  const parsed = parseShopify(req.body);
  const [markets, existing] = await Promise.all([
    prisma.market.findMany({ orderBy: { code: "asc" }, select: { id: true, code: true, name: true, currency: true, countries: true } }),
    prisma.product.findMany({ where: { handle: { in: parsed.products.map((p) => p.handle) } }, select: { handle: true } }),
  ]);
  const have = new Set(existing.map((e) => e.handle));
  const regionName = new Intl.DisplayNames(["en"], { type: "region" });
  res.json({
    token: keepParsed(parsed, uid(req)),
    skippedRows: parsed.skipped,
    priceColumns: parsed.priceColumns,
    markets: markets.map((m) => ({
      id: m.id, code: m.code, name: m.name, currency: m.currency,
      // "Price / United Kingdom" style columns Shopify adds when a store sells in several markets
      suggested: parsed.priceColumns.find((c) => parseJsonArr(m.countries).some((cc) => c.toLowerCase().endsWith(` / ${regionName.of(cc)?.toLowerCase()}`))) ?? null,
    })),
    products: parsed.products.map((p) => ({ handle: p.handle, title: p.title, status: p.status, variants: p.variants.length, images: p.images.length, exists: have.has(p.handle), samplePrice: p.variants[0]?.price ?? "" })),
  });
});

const parseJsonArr = (s: string) => parseJson<string[]>(s, []);

productsRouter.get("/import/log", (_req, res) => { res.json({ log: readImportLog() }); });

productsRouter.post("/import", async (req, res) => {
  const d = z.object({
    token: z.string().min(10).max(80),
    handles: z.array(z.string()).min(1).max(15),
    markets: z.array(z.object({ marketId: z.string(), source: z.string().max(200) })).min(1, "Choose at least one market to sell in"),
    images: z.boolean().default(true),
    publish: z.boolean().default(false),
  }).parse(req.body);
  const parsed = takeParsed(d.token, uid(req));
  const t0 = Date.now();
  importLog("INFO", `batch start: ${d.handles.length} products, markets=${JSON.stringify(d.markets)}, images=${d.images}, publish=${d.publish}`);
  const real = new Set((await prisma.market.findMany({ where: { id: { in: d.markets.map((m) => m.marketId) } }, select: { id: true } })).map((m) => m.id));
  if (d.markets.some((m) => !real.has(m.marketId))) throw Object.assign(new Error("unknown market"), { status: 400 });
  for (const m of d.markets) if (m.source !== "base" && !parsed.priceColumns.includes(m.source)) throw Object.assign(new Error("unknown price column"), { status: 400 });
  const wanted = new Set(d.handles);
  const out = [];
  for (const p of parsed.products.filter((x) => wanted.has(x.handle))) {
    const t1 = Date.now();
    try {
      const r = await importProduct(p, { markets: d.markets, images: d.images, publish: d.publish });
      importLog(r.status === "failed" ? "ERROR" : "INFO", `${p.handle}: ${r.status}${r.message ? ` - ${r.message}` : ""}${r.warnings.length ? ` [warnings: ${r.warnings.join("; ")}]` : ""} (${Date.now() - t1}ms)`);
      out.push(r);
    } catch (e) {
      importLog("ERROR", `${p.handle}: threw after ${Date.now() - t1}ms`, e);
      out.push({ handle: p.handle, status: "failed" as const, message: (e as Error).message.slice(0, 300), warnings: [] });
    }
  }
  importLog("INFO", `batch done in ${Date.now() - t0}ms: ${out.filter((x) => x.status === "created").length} created, ${out.filter((x) => x.status === "failed").length} failed`);
  res.json({ results: out });
});

// Which of these SKUs / barcodes are already used by another product? Powers the Generate buttons in the editor.
productsRouter.post("/codes/taken", async (req, res) => {
  const d = z.object({ skus: z.array(z.string().max(64)).max(200).default([]), barcodes: z.array(z.string().max(64)).max(200).default([]), productId: z.string().optional() }).parse(req.body);
  const other = d.productId ? { productId: { not: d.productId } } : {};
  const [s, b] = await Promise.all([
    d.skus.length ? prisma.variant.findMany({ where: { sku: { in: d.skus }, ...other }, select: { sku: true } }) : [],
    d.barcodes.length ? prisma.variant.findMany({ where: { barcode: { in: d.barcodes }, ...other }, select: { barcode: true } }) : [],
  ]);
  const lo = d.productId ? { variant: { productId: { not: d.productId } } } : {};
  const [ls, lb] = await Promise.all([
    d.skus.length ? prisma.inventoryLevel.findMany({ where: { sku: { in: d.skus }, ...lo }, select: { sku: true } }) : [],
    d.barcodes.length ? prisma.inventoryLevel.findMany({ where: { barcode: { in: d.barcodes }, ...lo }, select: { barcode: true } }) : [],
  ]);
  res.json({ skus: [...s, ...ls].map((x) => x.sku), barcodes: [...b, ...lb].map((x) => x.barcode) });
});

// Tags already used on other products and collections available for direct assignment.
productsRouter.get("/options/meta", async (_req, res) => {
  const rows = await prisma.product.findMany({ select: { tags: true } });
  const tags = [...new Set(rows.flatMap((r) => parseJson<string[]>(r.tags, [])))].sort((a, b) => a.localeCompare(b));
  const collections = await prisma.collection.findMany({ select: { id: true, title: true, kind: true }, orderBy: { title: "asc" } });
  res.json({ tags, collections });
});

productsRouter.get("/:id", async (req, res) => {
  // by id or by URL handle (the admin address uses the handle)
  const p = await prisma.product.findFirst({ where: { OR: [{ id: req.params.id }, { handle: req.params.id }] }, include });
  if (!p) return void res.status(404).json({ error: "not found" });
  res.json(await shapeFull(p));
});

productsRouter.post("/", async (req, res) => {
  const d = productInput.parse(req.body);
  await confineToMarkets(req, d);
  assertPrices(d);
  await assertLocationCodes(d);
  const p = await prisma.product.create({
    data: {
      title: d.title,
      handle: d.handle ? await uniqueHandle(normalizeHandle(d.handle)) : await freeHandle(slug(d.title) || "product"),
      description: sanitizeDescription(d.description),
      status: d.status,
      vendor: d.vendor,
      productType: d.productType,
      ...flags(d),
      tags: JSON.stringify(d.tags),
      notes: d.notes,
      markets: { create: d.marketIds.map((marketId) => ({ marketId, regions: regionsJson(d, marketId) })) },
      variants: { create: d.variants.map((v) => variantData(v, d.marketIds)) },
    },
    include,
  });
  await syncCollections(p.id, d.collectionIds);
  res.status(201).json(await shapeFull(await applyStock(d, p.id, actor(req).email)));
});

// Duplicate: a draft copy with the same options, prices, markets, images and collections. SKUs, barcodes and stock start empty
// (they must be unique / counted fresh), so nothing is sold twice by accident.
productsRouter.post("/:id/duplicate", async (req, res) => {
  const src = await prisma.product.findUnique({ where: { id: req.params.id }, include: { variants: { include: { prices: true } }, markets: true, images: { orderBy: { position: "asc" } }, collections: true } });
  if (!src) throw Object.assign(new Error("not found"), { status: 404 });
  const imageMap = new Map<string, string>(); // old image id -> new image id
  const created = await prisma.$transaction(async (tx) => {
    const p = await tx.product.create({
      data: {
        title: `${src.title} (copy)`.slice(0, 255),
        handle: await freeHandle(`${src.handle}-copy`),
        description: src.description, status: "draft", vendor: src.vendor, productType: src.productType,
        trackInventory: src.trackInventory, continueSelling: src.continueSelling, physical: src.physical, chargeTax: src.chargeTax,
        seoTitle: src.seoTitle, seoDescription: src.seoDescription, tags: src.tags, notes: src.notes, isGiftCard: src.isGiftCard,
        markets: { create: src.markets.map((m) => ({ marketId: m.marketId, regions: m.regions })) },
      },
    });
    for (const im of src.images) {
      const n = await tx.productImage.create({ data: { productId: p.id, alt: im.alt, position: im.position, width: im.width, height: im.height } });
      imageMap.set(im.id, n.id);
    }
    for (const v of src.variants) {
      await tx.variant.create({
        data: {
          productId: p.id, title: v.title, options: v.options, inventory: 0, weightG: v.weightG, costPerItem: v.costPerItem,
          packageLengthIn: v.packageLengthIn, packageWidthIn: v.packageWidthIn, packageHeightIn: v.packageHeightIn,
          packageWeightG: v.packageWeightG, showPackaging: v.showPackaging,
          imageId: v.imageId ? imageMap.get(v.imageId) ?? null : null,
          prices: { create: v.prices.map((x) => ({ marketId: x.marketId, amount: x.amount, compareAt: x.compareAt })) },
        },
      });
    }
    if (src.collections.length) await tx.collectionProduct.createMany({ data: src.collections.map((c) => ({ collectionId: c.collectionId, productId: p.id, position: c.position })) });
    return p;
  });
  // copy the picture files after the rows exist
  for (const [oldId, newId] of imageMap) {
    const [a, b] = [imageFiles(oldId), imageFiles(newId)];
    await Promise.all(a.map((f, i) => copyFile(path.join(UPLOAD_DIR, f), path.join(UPLOAD_DIR, b[i])).catch(() => {})));
  }
  await audit(req, "product_duplicated", `${src.title} -> ${created.handle}`);
  res.status(201).json({ id: created.id, handle: created.handle });
});

// Full replace of variants/prices: simple and predictable for an admin form.
// Variants that already have order items are kept by id so order history stays valid.
productsRouter.put("/:id", async (req, res) => {
  const d = productInput.parse(req.body);
  await confineToMarkets(req, d, req.params.id);
  assertPrices(d);
  await assertLocationCodes(d, req.params.id);
  const id = req.params.id;
  const oldPrices = new Map((await prisma.variantPrice.findMany({ where: { variant: { productId: id } } })).map((x) => [`${x.variantId}|${x.marketId}`, x]));
  const p = await prisma.$transaction(async (tx) => {
    const keepIds = d.variants.map((v) => v.id).filter((x): x is string => !!x);
    await tx.variant.deleteMany({ where: { productId: id, id: { notIn: keepIds }, orderItems: { none: {} } } });
    await tx.productMarket.deleteMany({ where: { productId: id } });
    for (const v of d.variants) {
      const { prices, ...rest } = variantData(v, d.marketIds);
      if (v.id) {
        await tx.variantPrice.deleteMany({ where: { variantId: v.id } });
        await tx.variant.update({ where: { id: v.id }, data: { ...rest, prices } });
        for (const [mid, np] of Object.entries(v.prices)) {
          const old = oldPrices.get(`${v.id}|${mid}`);
          if (old && d.marketIds.includes(mid)) await logPriceChange(tx, { variantId: v.id, marketId: mid, oldAmount: old.amount, newAmount: np.amount, oldCompareAt: old.compareAt, newCompareAt: np.compareAt && np.compareAt > np.amount ? np.compareAt : null, source: "product", actorEmail: actor(req).email });
        }
      } else {
        await tx.variant.create({ data: { ...rest, productId: id, prices } });
      }
    }
    return tx.product.update({
      where: { id },
      data: {
        title: d.title,
        ...(d.handle ? { handle: await uniqueHandle(normalizeHandle(d.handle), id) } : {}),
        description: sanitizeDescription(d.description),
        status: d.status,
        vendor: d.vendor,
        productType: d.productType,
        ...flags(d),
        tags: JSON.stringify(d.tags),
        notes: d.notes,
        markets: { create: d.marketIds.map((marketId) => ({ marketId, regions: regionsJson(d, marketId) })) },
      },
      include,
    });
  });
  await syncCollections(id, d.collectionIds);
  res.json(await shapeFull(await applyStock(d, id, actor(req).email)));
});

productsRouter.delete("/:id", async (req, res) => {
  requirePerm(req, "products.delete");
  const used = await prisma.orderItem.count({ where: { variant: { productId: req.params.id } } });
  if (used) {
    await prisma.product.update({ where: { id: req.params.id }, data: { status: "archived" } });
    return void res.json({ archived: true });
  }
  const imgs = await prisma.productImage.findMany({ where: { productId: req.params.id }, select: { id: true } });
  await prisma.product.delete({ where: { id: req.params.id } });
  await removeFiles(imgs.flatMap((i) => imageFiles(i.id)));
  res.json({ deleted: true });
});

// ---- images ----
const MAX_IMAGES = 10;

// Raw binary body (not multipart): the file is the request body, alt text in a header.
productsRouter.post("/:id/images", raw({ type: () => true, limit: "12mb" }), async (req, res) => {
  const productId = req.params.id as string;
  if (!(await prisma.product.findUnique({ where: { id: productId }, select: { id: true } }))) return void res.status(404).json({ error: "not found" });
  if (!Buffer.isBuffer(req.body) || !req.body.length) return void res.status(400).json({ error: "empty upload" });
  const count = await prisma.productImage.count({ where: { productId } });
  if (count >= MAX_IMAGES) return void res.status(400).json({ error: `max ${MAX_IMAGES} images per product` });

  const out = await processImage(req.body);
  const alt = decodeURIComponent(req.header("x-image-alt") ?? "").slice(0, 190);
  const last = await prisma.productImage.findFirst({ where: { productId }, orderBy: { position: "desc" }, select: { position: true } });
  const img = await prisma.productImage.create({ data: { productId, alt, position: (last?.position ?? -1) + 1, width: out.width, height: out.height } });
  try {
    await saveFile(`${img.id}.webp`, out.full);
    await saveFile(`${img.id}-thumb.webp`, out.thumb);
  } catch (e) {
    await prisma.productImage.delete({ where: { id: img.id } });
    throw e;
  }
  res.status(201).json({ id: img.id, alt: img.alt, position: img.position, width: img.width, height: img.height, ...imageUrls(img.id) });
});

productsRouter.put("/:id/images/order", async (req, res) => {
  const { ids } = z.object({ ids: z.array(z.string()) }).parse(req.body);
  const own = await prisma.productImage.findMany({ where: { productId: req.params.id }, select: { id: true } });
  if (ids.length !== own.length || !ids.every((i) => own.some((o) => o.id === i))) return void res.status(400).json({ error: "ids must list every image of this product" });
  await prisma.$transaction(ids.map((id, position) => prisma.productImage.update({ where: { id }, data: { position } })));
  res.json({ ok: true });
});

productsRouter.patch("/:id/images/:imageId", async (req, res) => {
  const { alt } = z.object({ alt: z.string().max(190) }).parse(req.body);
  const r = await prisma.productImage.updateMany({ where: { id: req.params.imageId, productId: req.params.id }, data: { alt } });
  if (!r.count) return void res.status(404).json({ error: "not found" });
  res.json({ ok: true });
});

productsRouter.delete("/:id/images/:imageId", async (req, res) => {
  const img = await prisma.productImage.findFirst({ where: { id: req.params.imageId, productId: req.params.id } });
  if (!img) return void res.status(404).json({ error: "not found" });
  await prisma.productImage.delete({ where: { id: img.id } });
  await prisma.variant.updateMany({ where: { productId: req.params.id, imageId: img.id }, data: { imageId: null } });
  await removeFiles(imageFiles(img.id));
  // keep positions dense so the cover is always position 0
  const rest = await prisma.productImage.findMany({ where: { productId: req.params.id }, orderBy: { position: "asc" }, select: { id: true } });
  await prisma.$transaction(rest.map((r, position) => prisma.productImage.update({ where: { id: r.id }, data: { position } })));
  res.json({ deleted: true });
});
