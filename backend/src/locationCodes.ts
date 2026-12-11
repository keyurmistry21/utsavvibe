import { prisma } from "./db.js";
import { marketOfLocation } from "./stock.js";

export type ProductCode = { sku: string | null; barcode: string | null };

export async function findLocationCode(code: string) {
  const row = await prisma.variantLocationCode.findFirst({
    where: { OR: [{ sku: code }, { barcode: code }] },
    include: { location: true },
  });
  if (!row) return null;
  return { ...row, marketId: row.location.active ? await marketOfLocation(prisma, row.location) : null };
}

export async function locationCodesMap(locationIds: string[], variantIds: string[]) {
  const byVariant = new Map<string, Record<string, ProductCode>>();
  if (!locationIds.length || !variantIds.length) return byVariant;
  const rows = await prisma.variantLocationCode.findMany({
    where: { locationId: { in: locationIds }, variantId: { in: variantIds } },
  });
  for (const { variantId, locationId, sku, barcode } of rows) {
    const entries = byVariant.get(variantId) ?? {};
    entries[locationId] = { sku, barcode };
    byVariant.set(variantId, entries);
  }
  return byVariant;
}
