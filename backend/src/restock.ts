import { z } from "zod";
import { csvCell } from "./csv.js";
import type { RestockRequest, Prisma } from "@prisma/client";

export const restockInput = z.object({
  market: z.string().trim().min(1).max(32).toUpperCase(),
  locationId: z.string().min(1).max(191).optional(),
  variantId: z.string().min(1).max(191),
  email: z.string().trim().email().max(254).toLowerCase(),
  phone: z.string().trim().max(40).regex(/^\+?[0-9 ().-]+$/).refine(value => /^\d{7,15}$/.test(value.replace(/\D/g, ""))),
});

export async function* restockCsv(batch: (after?: string) => Promise<RestockRequest[]>) {
  const headers = ["Date and time (UTC)", "Product and variant", "Variant ID", "Email", "Phone", "Market", "Store", "Visitor country", "Region", "City"];
  let after: string | undefined;
  let prefix = "\uFEFF" + headers.map(csvCell).join(",") + "\r\n";
  while (true) {
    const rows = await batch(after);
    if (!rows.length) {
      if (prefix) yield prefix;
      return;
    }
    yield prefix + rows.map(r => [
      r.createdAt.toISOString(), r.productName, r.variantId, r.email, r.phone, r.market,
      r.locationName, r.country, r.region, r.city,
    ].map(csvCell).join(",")).join("\r\n") + "\r\n";
    prefix = "";
    after = rows[rows.length - 1].id;
  }
}

const filter = z.string().trim().max(254).optional();
export const restockQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  from: z.string().datetime().optional(), until: z.string().datetime().optional(),
  market: filter, location: filter, country: filter, q: filter,
});

export function requestFilters(d: z.infer<typeof restockQuery>): Prisma.RestockRequestWhereInput {
  const search = d.q ? { contains: d.q } : undefined;
  return {
    market: d.market || undefined, locationId: d.location || undefined, country: d.country || undefined,
    createdAt: { gte: d.from ? new Date(d.from) : undefined, lt: d.until ? new Date(d.until) : undefined },
    OR: search ? [{ productName: search }, { email: search }, { phone: search }, { city: search }, { region: search }] : undefined,
  };
}
