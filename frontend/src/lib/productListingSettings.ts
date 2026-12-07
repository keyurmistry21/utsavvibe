export const productListingLoadingModes = {
  button: "Load More button",
  scroll: "Infinite scroll",
  both: "Infinite scroll and Load More button",
} as const;

export type ProductListingLoadingMode = keyof typeof productListingLoadingModes;
export type ProductListingSettings = { columns: number; initialCards: number; loadingMode: ProductListingLoadingMode };

export const defaultProductListingSettings: ProductListingSettings = { columns: 4, initialCards: 8, loadingMode: "button" };
export const productColumnChoices = [2, 3, 4, 5, 6];
export const initialCardChoices = Array.from({ length: 11 }, (_, index) => index + 2);
