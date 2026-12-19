export const productFilterNames = {
  location: "Location",
  category: "Category",
  size: "Size",
  color: "Color",
  price: "Price",
  availability: "Availability",
} as const;

export type ProductFilterId = keyof typeof productFilterNames;
export type ProductFilterSetting = { id: ProductFilterId; visible: boolean };

export const defaultProductFilters: ProductFilterSetting[] = (Object.keys(productFilterNames) as ProductFilterId[])
  .map((id) => ({ id, visible: true }));
