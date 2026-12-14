import { Router } from "express";
import { z } from "zod";
import { prisma, nextOrderNumber } from "../db.js";
import { actor, requirePerm, assertMarketAllowed, assertLocationAllowed, scopeCodes, scopeLocations, ownOrdersId, workingMarket } from "../auth.js";
import { priceTotals, taxRateFor, taxBreakdownFor } from "../money.js";
import { canSell, takeStock, allocateSale, marketOfLocation, onHandAtLocation } from "../stock.js";
import { findLocationCode, locationCodesMap } from "../locationCodes.js";
import { activePricingLocations, locationPriceMap } from "../locationPrices.js";
import { sendOrderConfirmation } from "../orderEmails.js";
import { alertLowStock } from "../lowStock.js";
import { createCheckoutSession } from "../checkout.js";
import { stripe } from "../stripe.js";
import { auditOrder } from "../audit.js";
import { catalogAccess, assertCatalogMarket } from "../catalogAccess.js";

// In-store sales: a signed-in salesperson scans a product QR, confirms the customer, and shows a one-off payment QR.
// The product QR itself only opens a public product page; nothing here is reachable without a staff session.
export const posRouter = Router();

const bad = (msg: string, status = 400) => Object.assign(new Error(msg), { status });
const PAY_WINDOW_MIN = 60; // payment QR stays valid this long (Stripe minimum is 30)

const include = { items: true, customer: true, market: true } as const;

// Product for a scanned code (SKU, barcode or a /p/<code> link): name, image, size, SKU, price and stock in the staff member's market.
posRouter.get("/lookup", async (req, res) => {
  const raw = String(req.query.code ?? "").trim().slice(0, 300);
  const m = raw.match(/\/p\/([^/?#]+)/);
  const code = (m ? decodeURIComponent(m[1]) : raw).slice(0, 64);
  if (!code) throw bad("Scan a product code");
  const { marketIds } = await catalogAccess(req);
  const requestedMarket = String(req.query.market ?? "").toUpperCase();
  const allowed = scopeCodes(req);
  if (requestedMarket && allowed && !allowed.includes(requestedMarket)) throw bad("You cannot work in that market", 403);
  const located = await findLocationCode(code);
  if (located) {
    assertLocationAllowed(req, located.locationId);
    if (!located.marketId) throw bad("The code's location is inactive.", 409);
    await assertMarketAllowed(req, located.marketId);
  }
  const own = located ? null : await prisma.inventoryLevel.findFirst({ where: { OR: [{ sku: code }, { barcode: code }] }, include: { market: true } });
  if (own) assertCatalogMarket(marketIds, own.marketId);
  const variantId = located?.variantId ?? own?.variantId;
  const v = await prisma.variant.findFirst({
    where: variantId ? { id: variantId } : { OR: [{ sku: code }, { barcode: code }] },
    include: { product: { include: { images: { orderBy: { position: "asc" }, take: 1 } } }, levels: true },
  });
  if (!v) throw bad(`No product with the code "${code}"`, 404);
  if (!v.qrActive) throw bad("This product's QR code has been switched off. Ask an admin.", 410);
  if (v.product.status !== "active") throw bad("This product is not on sale", 409);

  const wanted = own?.market.code ?? (requestedMarket || workingMarket(actor(req)) || "");
  const pm = await prisma.productMarket.findMany({ where: { productId: v.productId }, include: { market: true } });
  const sellable = pm.map((x) => x.market).filter((x) => x.active && (!marketIds || marketIds.includes(x.id)));
  const market = located ? sellable.find((x) => x.id === located.marketId) : sellable.find((x) => x.code === wanted) ?? sellable[0];
  if (!market) throw bad("This product isn't sold in a market you can work in", 403);
  const price = await prisma.variantPrice.findUnique({ where: { variantId_marketId: { variantId: v.id, marketId: market.id } } });
  const level = v.levels.find((l) => l.marketId === market.id);
  const locations = (await activePricingLocations(req)).filter((location) => location.marketId === market.id);
  const pricesByVariant = await locationPriceMap(market.id, locations.map((location) => location.id), [v.id]);
  const have = located ? await onHandAtLocation(prisma, v.id, located.locationId) : level?.quantity ?? 0;
  let options: Record<string, string> = {};
  try { options = JSON.parse(v.options); } catch { /* keep empty */ }
  res.json({
    variantId: v.id,
    productId: v.productId,
    title: v.product.title,
    variant: v.title === "Default" ? "" : v.title,
    options,
    sku: located?.sku || level?.sku || v.sku,
    scannedLocationId: located?.locationId,
    imageId: v.product.images[0]?.id ?? null,
    market: { id: market.id, code: market.code, currency: market.currency, name: market.name, taxInclusive: market.taxInclusive },
    price: price?.amount ?? null,
    locationPrices: pricesByVariant.get(v.id),
    stock: have,
    tracked: v.product.trackInventory,
    continueSelling: v.product.continueSelling,
    canSell: price != null && canSell(v.product, have, 1),
    locations: locations.map(({ id, name, region, isDefault }) => ({ id, name, region, isDefault })),
  });
});

const saleInput = z.object({
  marketId: z.string().min(1),
  items: z.array(z.object({ variantId: z.string().min(1), quantity: z.number().int().min(1).max(99), expectedUnitPrice: z.number().int().nonnegative().optional(), scannedLocationId: z.string().min(1).optional() })).min(1, "Add at least one item").max(30),
  locationId: z.string().optional(),
  name: z.string().trim().min(1, "Enter the customer's name").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  phone: z.string().trim().max(40).optional(),
  discount: z.number().int().min(0).default(0), // minor units off the items, set by the salesperson
  discountNote: z.string().trim().max(120).optional(),
  clientRef: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/).optional(), // set by an offline till; the same ref is never sold twice
  payWith: z.enum(["card", "cash", "terminal"]).default("card"), // card = Stripe payment QR; cash = taken at the counter, order closes at once
});

// Confirm the sale: price, tax and stock are decided here, never by the phone.
// card -> pending order + one-off Stripe payment link; cash -> paid and handed over immediately.
posRouter.post("/sale", async (req, res) => {
  const d = saleInput.parse(req.body);
  const user = actor(req);
  if (d.clientRef) {
    // already synced (the till retried after a dropped connection): answer with the order that exists
    const done = await prisma.order.findUnique({ where: { clientRef: d.clientRef } });
    if (done) await mine(req, done.id);
    if (done) return void res.status(200).json({ orderId: done.id, number: done.number, paid: done.paymentStatus === "paid", total: done.total, currency: done.currency, duplicate: true });
  }
  const market = await prisma.market.findFirst({ where: { id: d.marketId, active: true }, include: { regions: true } });
  if (!market) throw bad("unknown market");
  assertCatalogMarket((await catalogAccess(req)).marketIds, market.id);

  if (d.locationId) assertLocationAllowed(req, d.locationId);
  const location = d.locationId
    ? await prisma.location.findFirst({ where: { id: d.locationId, active: true } })
    : (await activePricingLocations(req)).find((candidate) => candidate.marketId === market.id);
  if (d.locationId && !location) throw bad("The selected location is no longer active", 409);
  const hasLocationPrice = location && await marketOfLocation(prisma, location) === market.id;
  if (location && !hasLocationPrice)
    throw bad("Choose a location in this sale’s market", 409);

  // merge repeated scans of the same variant, then price every line from the database
  const want = new Map<string, number>();
  const locationItems = new Set<string>();
  for (const it of d.items) {
    want.set(it.variantId, (want.get(it.variantId) ?? 0) + it.quantity);
    if (it.scannedLocationId) {
      if (!hasLocationPrice || it.scannedLocationId !== location.id) throw bad("A scanned label belongs to a different store.", 409);
      locationItems.add(it.variantId);
    }
  }
  const pricesByVariant = await locationPriceMap(market.id, hasLocationPrice ? [location.id] : [], [...want.keys()]);
  const lines: { variantId: string; title: string; quantity: number; unitPrice: number; taxable: boolean; physical: boolean; weightG: number; track: boolean; pricingLocationId?: string; pricingLocationName?: string }[] = [];
  for (const [variantId, quantity] of want) {
    const v = await prisma.variant.findUnique({ where: { id: variantId }, include: { product: { include: { markets: { where: { marketId: market.id }, select: { marketId: true } } } }, prices: { where: { marketId: market.id } }, levels: { where: { marketId: market.id } } } });
    if (!v || !v.qrActive || v.product.status !== "active" || !v.product.markets.length) throw bad("An item in the basket is not on sale any more", 409);
    const basePrice = v.prices[0]?.amount;
    const unitPrice = basePrice == null ? undefined : (location && pricesByVariant.get(variantId)?.[location.id]) ?? basePrice;
    const title = v.title === "Default" ? v.product.title : `${v.product.title} — ${v.title}`;
    if (unitPrice == null) throw bad(`"${title}" has no price in ${market.name}`);
    if (d.items.some((item) => item.variantId === variantId && item.expectedUnitPrice !== undefined && item.expectedUnitPrice !== unitPrice))
      throw bad(`The price for "${title}" changed. Check the current price before completing the sale.`, 409);
    const scannedLocation = locationItems.has(variantId) ? location : undefined;
    if (scannedLocation && !await prisma.variantLocationCode.findUnique({
      where: { variantId_locationId: { variantId, locationId: scannedLocation.id } }, select: { variantId: true },
    })) throw bad("A location label changed. Scan the product again.", 409);
    const marketStock = v.levels[0]?.quantity ?? v.inventory;
    const have = scannedLocation ? Math.min(marketStock, await onHandAtLocation(prisma, v.id, scannedLocation.id)) : marketStock;
    if (!canSell(v.product, have, quantity)) throw bad(`Only ${Math.max(0, have)} of ${title} in stock`, 409);
    lines.push({ variantId, title, quantity, unitPrice, taxable: v.product.chargeTax, physical: v.product.physical, weightG: v.weightG, track: v.product.trackInventory, ...(scannedLocation && { pricingLocationId: scannedLocation.id, pricingLocationName: scannedLocation.name }) });
  }

  const email = d.email;
  const existing = await prisma.customer.findUnique({ where: { email } });
  if (!existing) requirePerm(req, "customers.create"); // a sale to a new email adds a customer, which needs that permission
  const customer = existing ?? (await prisma.customer.create({ data: { email, name: d.name, phone: d.phone || null, tags: JSON.stringify(["in-store"]), notes: "" } }));

  const subtotal = lines.reduce((a, l) => a + l.unitPrice * l.quantity, 0);
  const taxableSubtotal = lines.filter((l) => l.taxable).reduce((a, l) => a + l.unitPrice * l.quantity, 0);
  if (d.discount > subtotal) throw bad("The discount is more than the items cost");
  const taxRateBps = taxRateFor(market, location?.region || undefined);
  const t = priceTotals({ exempt: customer.taxExempt, subtotal, taxableSubtotal, discount: d.discount, taxRateBps, inclusive: market.taxInclusive, shipping: 0 });
  const address = { firstName: d.name, line1: location?.line1 ?? "", city: location?.city ?? "", region: location?.region ?? "", postcode: location?.postcode ?? "", country: location?.country ?? "", phone: d.phone ?? "" };
  const cash = d.payWith === "cash";

  const order = await prisma.$transaction(async (tx) => {
    const o = await tx.order.create({
      data: {
        number: await nextOrderNumber(tx),
        status: cash ? "fulfilled" : "draft",
        ...(cash ? { paymentStatus: "paid", shippedAt: new Date() } : {}),
        channel: "in_store",
        ...(d.clientRef ? { clientRef: d.clientRef } : {}),
        createdById: user.id,
        salespersonId: user.id,
        salespersonName: user.name || user.email,
        locationId: location?.id ?? null,
        locationName: location?.name ?? null,
        customerId: customer.id,
        marketId: market.id,
        currency: market.currency,
        subtotal,
        discount: t.discount,
        discountNote: d.discount > 0 ? d.discountNote || "In-store discount" : null,
        tax: t.tax,
        taxBreakdown: taxBreakdownFor(market, location?.region || undefined, t.tax),
        shipping: 0,
        total: t.total,
        shippingName: d.name,
        shippingAddress: JSON.stringify(address),
        paymentMethod: cash ? "cash" : "stripe",
        notes: "",
        tags: JSON.stringify(["in-store"]),
        items: { create: lines.map(({ track, ...l }) => l) },
      },
      include,
    });
    if (cash) {
      // take the stock under a row lock so two counters can't sell the same last unit
      for (const l of lines) {
        await tx.$queryRaw`SELECT id FROM Variant WHERE id = ${l.variantId} FOR UPDATE`;
        if (l.track) {
          const v = await tx.variant.findUnique({ where: { id: l.variantId }, include: { product: { select: { continueSelling: true } }, levels: { where: { marketId: market.id } } } });
          const marketStock = v?.levels[0]?.quantity ?? v?.inventory ?? 0;
          const have = l.pricingLocationId ? Math.min(marketStock, await onHandAtLocation(tx, l.variantId, l.pricingLocationId)) : marketStock;
          if (!v?.product.continueSelling && have < l.quantity) throw bad(`Only ${Math.max(0, have)} of ${l.title} in stock`, 409);
          await takeStock(tx, l.variantId, l.quantity, market.id);
          await allocateSale(tx, l.variantId, l.quantity, market.id, location?.id);
        }
      }
    }
    return o;
  });

  if (cash) {
    void sendOrderConfirmation(order.id);
    void alertLowStock(lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })), market.id);
    await auditOrder(req, order, "in_store_sale_cash", `${(order.total / 100).toFixed(2)} ${order.currency}`);
    return void res.status(201).json({ orderId: order.id, number: order.number, paid: true, total: order.total, currency: order.currency });
  }

  if (d.payWith === "terminal") {
    // the card reader takes the payment: the browser asks /terminal/payment-intent next
    await auditOrder(req, order, "in_store_sale_created", "card reader");
    return void res.status(201).json({ orderId: order.id, number: order.number, terminal: true, total: order.total, currency: order.currency });
  }

  try {
    const session = await createCheckoutSession({
      orderId: order.id,
      orderNumber: order.number,
      marketCode: market.code,
      currency: market.currency,
      taxInclusive: market.taxInclusive,
      taxRateBps,
      lines: order.items,
      tax: order.tax,
      discount: order.discount,
      discountNote: order.discountNote,
      shipping: 0,
      shippingName: "In-store pickup",
      email,
      expiresInHours: PAY_WINDOW_MIN / 60,
    });
    await prisma.order.update({ where: { id: order.id }, data: { paymentLinkUrl: session.url, stripeSessionId: session.id } });
    await auditOrder(req, order, "in_store_sale_created");
    res.status(201).json({ orderId: order.id, number: order.number, url: session.url, total: order.total, currency: order.currency, expiresInMinutes: PAY_WINDOW_MIN });
  } catch (e) {
    await prisma.order.update({ where: { id: order.id }, data: { status: "cancelled", paymentStatus: "failed" } });
    throw e;
  }
});

// Only the salesperson's own in-store orders (owners and order managers see all) can be polled or cancelled from here.
async function mine(req: Parameters<typeof actor>[0], id: string) {
  const o = await prisma.order.findFirst({ where: { id, channel: "in_store" }, include });
  if (!o) throw bad("not found", 404);
  const { marketIds } = await catalogAccess(req);
  const locations = scopeLocations(req);
  const seller = ownOrdersId(req);
  if ((marketIds && !marketIds.includes(o.marketId)) || (locations && (!o.locationId || !locations.includes(o.locationId)))
    || (seller && o.salespersonId !== seller && o.createdById !== seller)) throw bad("not found", 404);
  return o;
}

// The salesperson's screen polls this until the Stripe webhook has marked the order paid.
posRouter.get("/sale/:id", async (req, res) => {
  const o = await mine(req, req.params.id);
  res.json({ number: o.number, status: o.status, paymentStatus: o.paymentStatus, total: o.total, currency: o.currency, url: o.paymentLinkUrl });
});

// Customer changed their mind: close the payment link and the pending order.
posRouter.post("/sale/:id/cancel", async (req, res) => {
  const o = await mine(req, req.params.id);
  if (o.status !== "draft" || o.paymentStatus === "paid") throw bad("This sale can no longer be cancelled", 409);
  if (o.stripeSessionId) await stripe().checkout.sessions.expire(o.stripeSessionId).catch(() => {});
  await prisma.order.update({ where: { id: o.id }, data: { status: "cancelled", paymentLinkUrl: null } });
  await auditOrder(req, o, "in_store_sale_cancelled");
  res.json({ ok: true });
});

// Everything a till needs to sell cash while offline: every sellable variant with its code, price and stock in the staff member's market.
posRouter.get("/catalog", async (req, res) => {
  const { marketIds } = await catalogAccess(req);
  const code = String(req.query.market ?? "").toUpperCase();
  const preferred = workingMarket(actor(req));
  const where = { active: true, ...(marketIds && { id: { in: marketIds } }) };
  let market = await prisma.market.findFirst({ where: { ...where, ...((code || preferred) && { code: code || preferred! }) }, orderBy: { code: "asc" } });
  if (!market && !code && preferred) market = await prisma.market.findFirst({ where, orderBy: { code: "asc" } });
  if (!market) throw bad("Choose a market first", 403);
  const variants = await prisma.variant.findMany({
    where: { qrActive: true, product: { status: "active", markets: { some: { marketId: market.id } } }, prices: { some: { marketId: market.id } } },
    include: { product: { include: { images: { orderBy: { position: "asc" }, take: 1 } } }, prices: { where: { marketId: market.id } }, levels: { where: { marketId: market.id } } },
    take: 3000,
  });
  const locations = (await activePricingLocations(req)).filter((location) => location.marketId === market.id);
  const locationIds = locations.map(({ id }) => id);
  const variantIds = variants.map(({ id }) => id);
  const [pricesByVariant, codesByVariant, stock] = await Promise.all([
    locationPriceMap(market.id, locationIds, variantIds),
    locationCodesMap(locationIds, variantIds),
    locationIds.length && variantIds.length ? prisma.locationStock.findMany({
      where: { variantId: { in: variantIds }, locationId: { in: locationIds } },
    }) : [],
  ]);
  const quantities = new Map(stock.map(({ variantId, locationId, quantity }) => [variantId + ":" + locationId, quantity]));
  res.json({
    savedAt: new Date().toISOString(),
    market: { id: market.id, code: market.code, currency: market.currency, name: market.name, taxInclusive: market.taxInclusive },
    locations: locations.map(({ id, name, isDefault }) => ({ id, name, isDefault })),
    items: variants.map((v) => {
      const lv = v.levels[0];
      let options: Record<string, string> = {};
      try { options = JSON.parse(v.options); } catch { /* none */ }
      const have = lv?.quantity ?? v.inventory;
      const locationCodes = Object.fromEntries(Object.entries(codesByVariant.get(v.id) ?? {}).map(([id, code]) =>
        [id, { ...code, stock: quantities.get(v.id + ":" + id) ?? 0 }]
      ));
      return { variantId: v.id, title: v.product.title, variant: v.title === "Default" ? "" : v.title, options, sku: lv?.sku || v.sku, codes: [v.sku, v.barcode, lv?.sku, lv?.barcode].filter(Boolean), locationCodes, imageId: v.product.images[0]?.id ?? null, price: v.prices[0].amount, locationPrices: pricesByVariant.get(v.id), stock: have, tracked: v.product.trackInventory, continueSelling: v.product.continueSelling, canSell: canSell(v.product, have, 1) };
    }),
  });
});
