import { z } from "zod";
import { defaultProductDetailSettings, getSetting, putSetting } from "./appSettings.js";
import { productListingInput } from "./productListingSettings.js";

const recentlyViewedInput = productListingInput.pick({ columns: true, initialCards: true });
const productDetailInput = z.object({ showRecentlyViewed: z.boolean(), recentlyViewed: recentlyViewedInput.optional() });

export async function loadProductDetailSettings() {
  const saved = await getSetting("productDetail");
  const recentlyViewed = recentlyViewedInput.safeParse(saved.recentlyViewed);
  return {
    showRecentlyViewed: productDetailInput.shape.showRecentlyViewed.catch(defaultProductDetailSettings.showRecentlyViewed).parse(saved.showRecentlyViewed),
    recentlyViewed: recentlyViewed.success ? recentlyViewed.data : defaultProductDetailSettings.recentlyViewed,
  };
}

export async function saveProductDetailSettings(input: unknown) {
  const { showRecentlyViewed, recentlyViewed } = productDetailInput.parse(input);
  const settings = { showRecentlyViewed, recentlyViewed: recentlyViewed ?? (await loadProductDetailSettings()).recentlyViewed };
  await putSetting("productDetail", settings);
  return settings;
}
