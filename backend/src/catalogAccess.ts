import type { Request } from "express";
import type { Prisma } from "@prisma/client";
import { scopeCodes, scopeLocations } from "./auth.js";
import { prisma } from "./db.js";
import { marketOfLocation } from "./stock.js";

export async function catalogAccess(req: Request) {
  const codes = scopeCodes(req);
  const locationIds = scopeLocations(req);
  const markets = codes ? await prisma.market.findMany({ where: { code: { in: codes } }, select: { id: true } }) : null;
  const marketIds = markets?.map(({ id }) => id) ?? null;
  if (!locationIds) return { marketIds, locationIds };

  const locations = await prisma.location.findMany({
    where: { active: true, id: { in: locationIds } }, select: { id: true, marketId: true, country: true },
  });
  const assigned = await Promise.all(locations.map(async (location) => ({ id: location.id, marketId: await marketOfLocation(prisma, location) })));
  const eligible = assigned.filter(({ marketId }) => marketId && (!marketIds || marketIds.includes(marketId)));
  return { marketIds: [...new Set(eligible.map(({ marketId }) => marketId!))], locationIds: eligible.map(({ id }) => id) };
}

export function catalogProductWhere(marketIds: string[] | null): Prisma.ProductWhereInput {
  return marketIds ? { markets: { some: { marketId: { in: marketIds } } } } : {};
}

export function assertCatalogMarket(marketIds: string[] | null, marketId: string) {
  if (marketIds && !marketIds.includes(marketId)) {
    throw Object.assign(new Error("An admin hasn't given you access to that market and location."), { status: 403 });
  }
}
