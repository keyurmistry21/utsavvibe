import type { Request } from "express";
import type { Prisma } from "@prisma/client";
import { scopeLocations } from "./auth.js";
import { prisma } from "./db.js";
import { marketOfLocation } from "./stock.js";

export async function activePricingLocations(req: Request) {
  const allowed = scopeLocations(req);
  const locations = await prisma.location.findMany({
    where: { active: true, ...(allowed ? { id: { in: allowed } } : {}) },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  return Promise.all(locations.map(async (location) => ({ ...location, marketId: await marketOfLocation(prisma, location) })));
}

export type LocationPriceFields = { amount: number | null; compareAt: number | null };
type LocationPriceKey = { variantId: string; locationId: string; marketId: string };

export function resolveLocationPrice(marketAmount: number, changes: Partial<LocationPriceFields>, saved?: LocationPriceFields | null): LocationPriceFields {
  const amount = changes.amount === undefined ? saved?.amount ?? null : changes.amount;
  const compareAt = changes.compareAt === undefined ? saved?.compareAt ?? null : changes.compareAt;
  if (changes.compareAt != null && changes.compareAt <= (amount ?? marketAmount)) {
    throw Object.assign(new Error("Location compare-at price must be higher than the selling price."), { status: 400 });
  }
  return { amount, compareAt };
}

export async function saveLocationPrice(tx: Prisma.TransactionClient, key: LocationPriceKey, marketAmount: number, changes: Partial<LocationPriceFields>) {
  const where = { variantId_locationId_marketId: key };
  const saved = await tx.locationPrice.findUnique({ where, select: { amount: true, compareAt: true } });
  const fields = resolveLocationPrice(marketAmount, changes, saved);
  if (fields.amount === null && fields.compareAt === null) await tx.locationPrice.deleteMany({ where: key });
  else await tx.locationPrice.upsert({ where, create: { ...key, ...fields }, update: fields });
}

export type PublicLocationPrice = { soldOut?: boolean; locationId: string; name: string; amount: number; compareAt: number | null; usesMarketPrice: boolean };
type PricedProduct = { trackInventory?: boolean; continueSelling?: boolean; id: string; variants: { id: string; prices: { amount: number; compareAt?: number | null }[] }[] };

export async function publicLocationPrices(marketId: string, products: PricedProduct[], includeStockLocations = false) {
  const result = new Map<string, PublicLocationPrice[]>();
  if (!products.length) return result;

  const where = { active: true, OR: [{ marketId }, { marketId: null }] };
  const overrides = await prisma.locationPrice.findMany({
    where: { marketId, variant: { productId: { in: products.map(({ id }) => id) } }, location: where },
    select: { variantId: true, locationId: true, amount: true, compareAt: true },
  });
  if (!overrides.length && !includeStockLocations) return result;

  const locations = await prisma.location.findMany({
    where,
    select: { id: true, name: true, marketId: true, country: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  const matches = await Promise.all(locations.map(async (location) => await marketOfLocation(prisma, location) === marketId));
  const marketLocations = locations.filter((_, index) => matches[index]);
  const matchingIds = new Set(marketLocations.map(({ id }) => id));

  const pricesByVariant = new Map<string, Map<string, LocationPriceFields>>();
  for (const { variantId, locationId, amount, compareAt } of overrides) {
    if (!matchingIds.has(locationId)) continue;
    const prices = pricesByVariant.get(variantId) ?? new Map<string, LocationPriceFields>();
    prices.set(locationId, { amount, compareAt });
    pricesByVariant.set(variantId, prices);
  }

  // Product detail pages also need the store selector for inventory-only locations.
  const showStock = includeStockLocations && marketLocations.length > 1;
  const scopedVariants = products.flatMap(product =>
    product.trackInventory === false || product.continueSelling || (!showStock && !product.variants.some(v => pricesByVariant.has(v.id)))
      ? [] : product.variants.map(v => v.id));
  const tracked = new Set(scopedVariants);
  const stock = scopedVariants.length ? await prisma.locationStock.findMany({
    where: { variantId: { in: scopedVariants }, locationId: { in: [...matchingIds] } },
    select: { variantId: true, locationId: true, quantity: true },
  }) : [];
  const assigned = new Set(stock.map(row => row.variantId));
  const available = new Set(stock.filter(row => row.quantity > 0).map(row => row.variantId + "/" + row.locationId));

  for (const product of products) {
    const customPricing = product.variants.some(variant => variant.prices.length && pricesByVariant.has(variant.id));
    for (const variant of product.variants) {
      const marketPrice = variant.prices[0];
      // Market-only inventory has no store allocation. Keep its existing checkout path.
      if (!marketPrice || (!customPricing && !(showStock && assigned.has(variant.id)))) continue;
      const overrides = pricesByVariant.get(variant.id);
      result.set(variant.id, marketLocations.map(({ id, name }) => {
        const store = overrides?.get(id);
        const amount = store?.amount ?? marketPrice.amount;
        const compareAt = store?.compareAt ?? marketPrice.compareAt;
        return {
          soldOut: tracked.has(variant.id) && !available.has(variant.id + "/" + id),
          locationId: id, name, amount, usesMarketPrice: store?.amount == null,
          compareAt: compareAt != null && compareAt > amount ? compareAt : null,
        };
      }));
    }
  }

  return result;
}

export async function locationPriceMap(marketId: string, locationIds: string[], variantIds: string[]) {
  const result = new Map<string, Record<string, number>>();
  if (!locationIds.length || !variantIds.length) return result;
  const rows = await prisma.locationPrice.findMany({
    where: { marketId, locationId: { in: locationIds }, variantId: { in: variantIds }, amount: { not: null } },
    select: { variantId: true, locationId: true, amount: true },
  });
  for (const row of rows) {
    if (row.amount == null) continue;
    let prices = result.get(row.variantId);
    if (!prices) {
      prices = Object.create(null) as Record<string, number>;
      result.set(row.variantId, prices);
    }
    prices[row.locationId] = row.amount;
  }
  return result;
}
