import { Router } from "express";
import { z } from "zod";
import { audit } from "../audit.js";
import { assertLocationAllowed, assertMarketAllowed, scopeCodes } from "../auth.js";
import { prisma } from "../db.js";
import { activePricingLocations, saveLocationPrice } from "../locationPrices.js";
import { marketOfLocation } from "../stock.js";
import { catalogAccess, catalogProductWhere } from "../catalogAccess.js";

export const locationPricesRouter = Router();

const bad = (message: string, status = 400) => Object.assign(new Error(message), { status });

const priceInput = z.strictObject({
  locationId: z.string().min(1),
  marketId: z.string().min(1),
  rows: z.array(z.strictObject({
    variantId: z.string().min(1),
    amount: z.number().int().min(0).max(100_000_000).nullish(),
    compareAt: z.number().int().min(0).max(100_000_000).nullish(),
  }).refine(({ amount, compareAt }) => amount !== undefined || compareAt !== undefined, "Enter a location price or compare-at price")).min(1).max(2000),
});

locationPricesRouter.get("/:productId", async (req, res) => {
  const { marketIds } = await catalogAccess(req);
  const [product, locations] = await Promise.all([
    prisma.product.findFirst({
      where: { id: req.params.productId, ...catalogProductWhere(marketIds) },
      select: {
        markets: { select: { market: { select: { id: true, code: true, currency: true, active: true } } } },
        variants: {
          orderBy: [{ title: "asc" }, { id: "asc" }],
          select: { id: true, title: true, prices: { select: { marketId: true, amount: true, compareAt: true } } },
        },
      },
    }),
    activePricingLocations(req),
  ]);
  if (!product) throw bad("Product not found", 404);

  const scope = scopeCodes(req);
  const markets = new Map(product.markets.map(({ market }) => [market.id, market]));
  const eligible = locations.flatMap((location) => {
    const market = location.marketId ? markets.get(location.marketId) : undefined;
    return market?.active && (!scope || scope.includes(market.code)) ? [{ location, market }] : [];
  });
  const overrides = eligible.length ? await prisma.locationPrice.findMany({
    where: {
      variant: { productId: req.params.productId },
      locationId: { in: eligible.map(({ location }) => location.id) },
    },
    select: { variantId: true, locationId: true, marketId: true, amount: true, compareAt: true },
  }) : [];
  const prices = new Map(overrides.map((row) => [`${row.variantId}:${row.locationId}:${row.marketId}`, row]));

  res.json({
    locations: eligible.flatMap(({ location, market }) => {
      const variants = product.variants.flatMap((variant) => {
        const base = variant.prices.find((price) => price.marketId === market.id);
        if (!base) return [];
        const override = prices.get(`${variant.id}:${location.id}:${market.id}`);
        return [{
          id: variant.id, title: variant.title, marketAmount: base.amount, marketCompareAt: base.compareAt,
          amount: override?.amount ?? null, compareAt: override?.compareAt ?? null,
        }];
      });
      return variants.length ? [{ id: location.id, name: location.name, marketId: market.id, code: market.code, currency: market.currency, variants }] : [];
    }),
  });
});

locationPricesRouter.put("/:productId", async (req, res) => {
  const input = priceInput.parse(req.body);
  assertLocationAllowed(req, input.locationId);
  await assertMarketAllowed(req, input.marketId);
  const productId = req.params.productId;
  const ids = input.rows.map((row) => row.variantId);
  if (new Set(ids).size !== ids.length) throw bad("Each variant can only appear once");

  await prisma.$transaction(async (tx) => {
    const location = await tx.location.findFirst({ where: { id: input.locationId, active: true } });
    if (!location) throw bad("Location not found or inactive", 404);
    const marketId = await marketOfLocation(tx, location);
    if (marketId !== input.marketId) throw bad("The location's market changed. Reopen the editor and try again.", 409);
    for (const variantId of [...ids].sort()) await tx.$queryRaw`SELECT id FROM Variant WHERE id = ${variantId} FOR UPDATE`;
    const available = await tx.variantPrice.findMany({
      where: {
        marketId,
        market: { active: true },
        variantId: { in: ids },
        variant: { productId, product: { markets: { some: { marketId } } } },
      },
      select: { variantId: true, amount: true },
    });
    if (available.length !== ids.length) throw bad("One or more variants are no longer priced in this market. Reopen the editor and try again.", 409);
    const marketAmounts = new Map(available.map(({ variantId, amount }) => [variantId, amount]));

    for (const { variantId, ...changes } of input.rows) {
      await saveLocationPrice(tx, { variantId, locationId: location.id, marketId }, marketAmounts.get(variantId)!, changes);
    }
  });
  await audit(req, "location_prices_updated", `${input.rows.length} prices on product ${productId} at location ${input.locationId}`);
  res.json({ updated: input.rows.length });
});
