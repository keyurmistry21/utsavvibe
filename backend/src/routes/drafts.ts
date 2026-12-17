import type { Prisma } from "@prisma/client";
import { advanceFields, advanceInput, type Advance } from "../draftAdvance.js";
import { Router } from "express";
import type { Request } from "express";
import { assertLocationAllowed, assertMarketAllowed, orderScopeParam, actor, scopeLocations } from "../auth.js";
import { auditOrder } from "../audit.js";
import { z } from "zod";
import { prisma, nextOrderNumber, parseJson } from "../db.js";
import { priceTotals, pickShipping, taxRateFor, taxBreakdownFor } from "../money.js";
import { activeLocationsForMarket, canSell, shouldDecrement, takeStock, allocateSale, marketOfLocation } from "../stock.js";
import { createCheckoutSession } from "../checkout.js";
import { stripe } from "../stripe.js";
import { sendOrderConfirmation, sendPaymentLinkEmail } from "../orderEmails.js";
import { catalogAccess, assertCatalogMarket } from "../catalogAccess.js";

// Draft orders: staff-created orders (phone/WhatsApp/wholesale). Become real orders once paid.
export const draftsRouter = Router();

const bad = (msg: string, status = 400) => Object.assign(new Error(msg), { status });

const draftInput = z.object({
  marketId: z.string(),
  locationId: z.string().min(1).max(100).nullable().optional(),
  // staff can save a draft with only products; customer and address are needed before collecting payment
  customerId: z.string().nullable().optional(),
  // catalog item (variantId, price optional override) or custom item (title + price, no stock tracking)
  items: z
    .array(
      z
        .object({
          variantId: z.string().optional(),
          title: z.string().trim().min(1).max(190).optional(),
          quantity: z.number().int().min(1).max(999),
          unitPrice: z.number().int().min(0).optional(),
          // custom items only
          taxable: z.boolean().optional(),
          physical: z.boolean().optional(),
          weightG: z.number().int().min(0).max(1_000_000).optional(),
        })
        .refine((i) => i.variantId || (i.title && i.unitPrice != null), "custom items need a title and a price"),
    )
    .min(1, "add at least one item"),
  address: z
    .object({
      firstName: z.string().optional(),
      lastName: z.string().optional(),
      company: z.string().optional(),
      phone: z.string().optional(),
      line1: z.string().default(""),
      line2: z.string().optional(),
      city: z.string().default(""),
      region: z.string().optional(),
      postcode: z.string().default(""),
      country: z.string().max(2).default(""),
    })
    .default({ line1: "", city: "", postcode: "", country: "" }),
  shippingRateId: z.string().optional(),
  customShipping: z.number().int().min(0).optional(),
  discount: z.number().int().min(0).default(0),
  discountNote: z.string().optional(),
  notes: z.string().default(""),
  tags: z.array(z.string()).default([]),
});
type DraftInput = z.infer<typeof draftInput>;

// Same pricing rules as the storefront, except staff may override unit prices, shipping and discount.
async function build(d: DraftInput, req: Request) {
  const market = await prisma.market.findUnique({ where: { id: d.marketId }, include: { shippingRates: true, regions: true } });
  if (!market) throw bad("unknown market");
  const { marketIds } = await catalogAccess(req);
  assertCatalogMarket(marketIds, market.id);
  const lines = [];
  for (const it of d.items) {
    if (!it.variantId) {
      lines.push({ variantId: null as string | null, title: it.title!, quantity: it.quantity, unitPrice: it.unitPrice!, taxable: it.taxable ?? true, physical: it.physical ?? true, weightG: it.weightG ?? 0 });
      continue;
    }
    const v = await prisma.variant.findUnique({ where: { id: it.variantId }, include: { product: { include: { markets: { where: { marketId: market.id }, select: { marketId: true } } } }, prices: { where: { marketId: market.id } } } });
    if (v?.product.isGiftCard) throw Object.assign(new Error("Gift cards can't be added to draft orders. Create one under Gift cards instead."), { status: 400 });
    if (!v || (marketIds && !v.product.markets.length)) throw bad("Item not found in your assigned market", 404);
    const unitPrice = it.unitPrice ?? v.prices[0]?.amount;
    if (unitPrice == null) throw bad(`"${v.product.title}" has no price in ${market.name}. Set a custom price.`);
    lines.push({
      variantId: v.id,
      title: v.title === "Default" ? v.product.title : `${v.product.title} — ${v.title}`,
      quantity: it.quantity,
      unitPrice,
      taxable: v.product.chargeTax,
      physical: v.product.physical,
      weightG: v.weightG,
    });
  }
  const customer = d.customerId ? await prisma.customer.findUnique({ where: { id: d.customerId } }) : null;
  if (d.customerId && !customer) throw bad("customer not found");
  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const ship = pickShipping(market.shippingRates, subtotal, d.shippingRateId);
  // nothing physical in the order (e.g. only a service) means nothing to ship
  const needsShipping = lines.some((l) => l.physical);
  const shipping = d.customShipping ?? (needsShipping ? ship.amount : 0);
  const taxableSubtotal = lines.filter((l) => l.taxable).reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const taxRateBps = taxRateFor(market, d.address.region || undefined);
  const t = priceTotals({ exempt: customer?.taxExempt, subtotal, taxableSubtotal, discount: d.discount, taxRateBps, inclusive: market.taxInclusive, shipping });
  return { market, customer, taxRateBps, lines, subtotal, shipping, shippingRateName: ship.rate?.name ?? "Shipping", ...t };
}

async function draftLocation(req: Request, marketId: string, locationId: string | null | undefined) {
  if (locationId === undefined) return {};
  if (locationId === null) return { locationId: null, locationName: null };
  assertLocationAllowed(req, locationId);
  const location = await prisma.location.findFirst({
    where: { id: locationId, active: true },
    select: { id: true, name: true, marketId: true, country: true },
  });
  if (!location || await marketOfLocation(prisma, location) !== marketId) {
    throw bad("Choose an available store location for this market");
  }
  return { locationId: location.id, locationName: location.name };
}

// Name printed on the label: the address contact if given, else the customer.
const shipName = (d: DraftInput, customerName?: string | null) => `${d.address.firstName ?? ""} ${d.address.lastName ?? ""}`.trim() || customerName || "";

const include = { items: true, customer: true, market: { include: { regions: true } } } as const;
draftsRouter.param("id", orderScopeParam);

draftsRouter.get("/locations", async (req, res) => {
  const { marketId } = z.object({ marketId: z.string().min(1) }).parse(req.query);
  await assertMarketAllowed(req, marketId);
  res.json(await activeLocationsForMarket(prisma, marketId, scopeLocations(req)));
});

draftsRouter.post("/quote", async (req, res) => {
  const d = draftInput.parse(req.body);
  const b = await build(d, req);
  res.json({ region: d.address.region || null, currency: b.market.currency, taxInclusive: b.market.taxInclusive, taxRateBps: b.taxRateBps, lines: b.lines, subtotal: b.subtotal, discount: b.discount, tax: b.tax, shipping: b.shipping, total: b.total });
});

draftsRouter.post("/", async (req, res) => {
  const advance = advanceInput.optional().parse(req.body?.advance);
  const d = draftInput.parse(req.body);
  const b = await build(d, req);
  const location = await draftLocation(req, b.market.id, d.locationId);
  const order = await prisma.$transaction(async (tx) => {
    const created = await tx.order.create({
      data: {
        number: await nextOrderNumber(tx),
        createdById: actor(req).id,
        status: "draft",
        customerId: b.customer?.id ?? null,
        marketId: b.market.id,
        ...location,
        currency: b.market.currency,
        subtotal: b.subtotal,
        discount: b.discount,
        discountNote: d.discountNote || null,
        tax: b.tax,
        taxBreakdown: taxBreakdownFor(b.market, d.address.region || undefined, b.tax),
        shipping: b.shipping,
        total: b.total,
        shippingName: shipName(d, b.customer?.name),
        shippingAddress: JSON.stringify(d.address),
        notes: d.notes,
        tags: JSON.stringify(d.tags),
        items: { create: b.lines },
      },
      include,
    });
    return advance ? recordAdvance(tx, created, advance) : created;
  });
  if (advance) await logAdvance(req, order, advance);
  res.status(201).json(order);
});

async function getDraft(id: string) {
  const o = await prisma.order.findUnique({ where: { id }, include });
  if (!o) throw bad("not found", 404);
  if (o.status !== "draft") throw bad("only draft orders can be changed this way", 409);
  return o;
}

draftsRouter.put("/:id", async (req, res) => {
  const draft = await getDraft(req.params.id);
  const d = draftInput.parse(req.body);
  const b = await build(d, req);
  const marketChanged = draft.marketId !== b.market.id;
  if (marketChanged) {
    if (!b.market.active) throw bad("Choose an active market");
    if (d.address.country && !parseJson<string[]>(b.market.countries, []).includes(d.address.country)) {
      throw bad("Choose an address in the new market");
    }
    if (d.address.region && !b.market.regions.some((region) => region.code === d.address.region?.toUpperCase())) {
      throw bad("Choose a state or province in the new market");
    }
  }
  const locationId = d.locationId === undefined && marketChanged ? null : d.locationId;
  const location = await draftLocation(req, b.market.id, locationId);
  if (draft.stripeSessionId) await expireDraftSession(draft.stripeSessionId);
  const order = await prisma.order.update({
    where: {
      id: draft.id, status: "draft", paymentStatus: "pending", marketId: draft.marketId,
      OR: [{ stripeSessionId: draft.stripeSessionId }, { stripeSessionId: null }],
    },
    data: {
      customerId: b.customer?.id ?? null,
      marketId: b.market.id,
      ...location,
      currency: b.market.currency,
      subtotal: b.subtotal,
      discount: b.discount,
      discountNote: d.discountNote || null,
      tax: b.tax,
      taxBreakdown: taxBreakdownFor(b.market, d.address.region || undefined, b.tax),
      shipping: b.shipping,
      total: b.total,
      shippingName: shipName(d, b.customer?.name),
      shippingAddress: JSON.stringify(d.address),
      notes: d.notes,
      tags: JSON.stringify(d.tags),
      // prices changed, so any earlier payment link is stale
      paymentLinkUrl: null,
      stripeSessionId: null,
      items: { deleteMany: {}, create: b.lines },
    },
    include,
  }).catch((error) => {
    if (error.code === "P2025") throw bad("The draft changed. Refresh it before saving.", 409);
    throw error;
  });
  if (marketChanged) await auditOrder(req, order, "order_market_changed", `${draft.market.name} to ${b.market.name}`);
  res.json(order);
});

async function expireDraftSession(sessionId: string) {
  const sessions = stripe().checkout.sessions;
  try {
    await sessions.expire(sessionId);
  } catch {
    const session = await sessions.retrieve(sessionId).catch(() => null);
    if (session?.status !== "expired") {
      throw bad("The existing payment link could not be closed. Check its payment status before saving.", 409);
    }
  }
}

// Create a Stripe-hosted payment link the staff member can send to the customer.
// Tax depends on the destination, so regions must be known before money changes hands.
function assertReady(o: Awaited<ReturnType<typeof getDraft>>, needEmail: boolean) {
  if (needEmail && !o.customer?.email) throw bad("Add a customer email before creating a payment link");
  const region = (JSON.parse(o.shippingAddress).region ?? "") as string;
  if (o.market.regions.length && !region) throw bad(`Add the delivery ${o.market.code === "US" ? "state" : "province"} first so tax is correct`);
}

draftsRouter.post("/:id/payment-link", async (req, res) => {
  const o = await getDraft(req.params.id);
  assertReady(o, true);
  if (o.stripeSessionId) await expireDraftSession(o.stripeSessionId);
  const session = await createCheckoutSession({
    orderId: o.id,
    orderNumber: o.number,
    marketCode: o.market.code,
    currency: o.currency,
    taxInclusive: o.market.taxInclusive,
    taxRateBps: o.market.regions.find((r) => r.code === (JSON.parse(o.shippingAddress).region ?? "").toUpperCase())?.taxRateBps ?? o.market.taxRateBps,
    lines: o.items,
    tax: o.tax,
    discount: o.discount,
    discountNote: o.discountNote,
    shipping: o.shipping,
    shippingName: "Shipping",
    email: o.customer!.email!,
    expiresInHours: 24,
  });
  const linked = await prisma.order.updateMany({
    where: {
      id: o.id, status: "draft", paymentStatus: "pending", marketId: o.marketId,
      OR: [{ stripeSessionId: o.stripeSessionId }, { stripeSessionId: null }],
    },
    data: { paymentLinkUrl: session.url, stripeSessionId: session.id, paymentExpiredAt: null },
  });
  if (!linked.count) {
    await expireDraftSession(session.id);
    throw bad("The draft changed. Refresh it before creating a payment link.", 409);
  }
  await auditOrder(req, o, "order_payment_link_created");
  res.json({ url: session.url, expiresInHours: 24 });
});

type Draft = Awaited<ReturnType<typeof getDraft>>;

async function recordAdvance(tx: Prisma.TransactionClient, o: Draft, advance: Advance) {
  assertReady(o, false);
  const changed = await tx.order.updateMany({
    where: {
      id: o.id, status: "draft", paymentStatus: "pending", manualPaidAmount: 0,
      marketId: o.marketId, locationId: o.locationId, total: o.total, tags: o.tags,
      stripePaymentIntentId: null, OR: [{ stripeSessionId: o.stripeSessionId }, { stripeSessionId: null }],
    },
    data: advanceFields(o, advance),
  });
  if (!changed.count) throw bad("The draft changed. Refresh before recording an advance.", 409);
  const order = await tx.order.findUniqueOrThrow({ where: { id: o.id }, include });
  assertReady(order, false);
  await takeDraftStock(tx, order);
  return order;
}

async function logAdvance(req: Request, order: Draft, advance: Advance) {
  await auditOrder(req, order, "order_placed_from_draft");
  await auditOrder(req, order, "order_manual_payment_recorded", (advance.amount / 100).toFixed(2) + " " + order.currency + ", " + advance.method);
  if (advance.notify && order.customer?.email) await sendOrderConfirmation(order.id);
}

draftsRouter.post("/:id/advance", async (req, res) => {
  const advance = advanceInput.parse(req.body);
  const draft = await getDraft(req.params.id);
  assertReady(draft, false);
  if (draft.stripePaymentIntentId) throw bad("Resolve the existing card payment first.", 409);
  advanceFields(draft, advance);
  if (draft.stripeSessionId) await expireDraftSession(draft.stripeSessionId);
  const order = await prisma.$transaction(tx => recordAdvance(tx, draft, advance));
  await logAdvance(req, order, advance);
  res.json(order);
});

// Converts the draft into an open order and takes stock. `paid` = payment taken outside Stripe; otherwise the order is created with payment pending.
async function convertDraft(id: string, paid: { method: "cash" | "bank_transfer" | "other" } | null) {
  const o = await getDraft(id);
  assertReady(o, false);
  const order = await prisma.$transaction(async (tx) => {
    await takeDraftStock(tx, o);
    return updateDraft(tx, o, paid);
  });
  if (paid && o.stripeSessionId) await stripe().checkout.sessions.expire(o.stripeSessionId).catch(() => {});
  return order;
}

async function takeDraftStock(tx: Prisma.TransactionClient, o: Draft) {
    for (const i of o.items) {
      if (!i.variantId) continue;
      const v = await tx.variant.findUnique({ where: { id: i.variantId }, include: { product: { select: { trackInventory: true, continueSelling: true } } } });
      if (!v || !canSell(v.product, v.inventory, i.quantity)) throw bad(`insufficient stock for ${i.title}`, 409);
      if (shouldDecrement(v.product)) { await takeStock(tx, i.variantId, i.quantity, o.marketId); await allocateSale(tx, i.variantId, i.quantity, o.marketId, o.locationId); }
    }
}
async function updateDraft(tx: Prisma.TransactionClient, o: Draft, paid: { method: string } | null) {
    return tx.order.update({
      where: { id: o.id, status: "draft", paymentStatus: "pending", marketId: o.marketId },
      data: paid ? { status: "open", paymentStatus: "paid", paymentMethod: paid.method } : { status: "open", paymentStatus: "pending" },
      include,
    }).catch((error) => {
      if (error.code === "P2025") throw bad("The draft changed. Refresh it before creating the order.", 409);
      throw error;
    });
}

// Paid outside Stripe (cash, bank transfer).
draftsRouter.post("/:id/mark-paid", async (req, res) => {
  const { method, notify } = z.object({ method: z.enum(["cash", "bank_transfer", "other"]), notify: z.boolean().default(true) }).parse(req.body);
  const order = await convertDraft(req.params.id, { method });
  await auditOrder(req, order, "order_placed_from_draft");
  await auditOrder(req, order, "order_marked_paid", `${(order.total / 100).toFixed(2)} ${order.currency}, ${method}`);
  const email = notify ? await sendOrderConfirmation(order.id) : { status: "skipped" as const };
  res.json({ ...order, email: email.status });
});

// Payment pending (pay later, invoice, payment link still open): the draft becomes a real order, stock is taken, payment stays "pending".
draftsRouter.post("/:id/create-order", async (req, res) => {
  const { notify } = z.object({ notify: z.boolean().default(false) }).parse(req.body ?? {});
  const order = await convertDraft(req.params.id, null);
  await auditOrder(req, order, "order_placed_from_draft");
  const email = notify ? await sendOrderConfirmation(order.id) : { status: "skipped" as const };
  res.json({ ...order, email: email.status });
});

// Email the existing Stripe payment link to the customer (creating it first is a separate click, so staff see the link).
draftsRouter.post("/:id/email-payment-link", async (req, res) => {
  await getDraft(req.params.id);
  const r = await sendPaymentLinkEmail(req.params.id);
  if (r.status === "no_email") throw bad("Add a customer email first");
  if (r.status === "no_link") throw bad("Create the payment link first");
  if (r.status !== "sent") throw bad("error" in r && r.error ? r.error : "Could not send the email", 502);
  res.json({ sent: true });
});

draftsRouter.delete("/:id", async (req, res) => {
  const o = await getDraft(req.params.id);
  if (o.stripeSessionId) await stripe().checkout.sessions.expire(o.stripeSessionId).catch(() => {});
  await prisma.order.delete({ where: { id: o.id } });
  res.json({ deleted: true });
});
