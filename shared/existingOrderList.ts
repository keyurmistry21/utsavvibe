export const importedSorts = ["placed", "number", "name", "products", "street", "marketing"] as const;
export const importedFilters = ["country", "year", "customerType", "province", "city", "payment", "fulfillment", "marketing"] as const;
export type ImportedFilter = typeof importedFilters[number];
export type ImportedOptions = Partial<Record<ImportedFilter, string[]>>;
