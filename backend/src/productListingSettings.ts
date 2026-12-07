import { z } from "zod";
import { defaultProductListingSettings, getSetting, productListingLoadingModes, putSetting } from "./appSettings.js";

export const productListingInput = z.object({
  columns: z.number().int().min(2).max(6),
  initialCards: z.number().int().min(2).max(12),
  loadingMode: z.enum(productListingLoadingModes).default(defaultProductListingSettings.loadingMode),
});

export async function loadProductListingSettings() {
  const saved = await getSetting("productListing");
  return {
    columns: productListingInput.shape.columns.catch(defaultProductListingSettings.columns).parse(saved.columns),
    initialCards: productListingInput.shape.initialCards.catch(defaultProductListingSettings.initialCards).parse(saved.initialCards),
    loadingMode: productListingInput.shape.loadingMode.catch(defaultProductListingSettings.loadingMode).parse(saved.loadingMode),
  };
}

export async function saveProductListingSettings(input: unknown) {
  const settings = productListingInput.parse(input);
  await putSetting("productListing", settings);
  return settings;
}
