import { z } from "zod";
import { parseJson, prisma } from "./db.js";

const filterIds = ["category", "size", "color", "price", "availability"] as const;
const settingKey = "collectionProductFilters";
export const productFiltersInput = z.array(z.object({
  id: z.enum(filterIds),
  visible: z.boolean(),
})).length(filterIds.length).refine((filters) => new Set(filters.map(({ id }) => id)).size === filterIds.length, {
  message: "Each product filter must appear exactly once.",
});

type ProductFilters = z.infer<typeof productFiltersInput>;
const defaults = (): ProductFilters => filterIds.map((id) => ({ id, visible: true }));

export async function loadProductFilters(): Promise<ProductFilters> {
  const row = await prisma.setting.findUnique({ where: { key: settingKey } });
  const saved = productFiltersInput.safeParse(parseJson(row?.value ?? "", null));
  return saved.success ? saved.data : defaults();
}

export async function saveProductFilters(filters: ProductFilters) {
  const value = JSON.stringify(filters);
  await prisma.setting.upsert({ where: { key: settingKey }, create: { key: settingKey, value }, update: { value } });
  return filters;
}
