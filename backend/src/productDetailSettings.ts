import { z } from "zod";
import { getSetting, putSetting } from "./appSettings.js";

const productDetailInput = z.object({ showRecentlyViewed: z.boolean() });

export async function loadProductDetailSettings() {
  const settings = productDetailInput.safeParse(await getSetting("productDetail"));
  return settings.success ? settings.data : { showRecentlyViewed: true };
}

export async function saveProductDetailSettings(input: unknown) {
  const settings = productDetailInput.parse(input);
  await putSetting("productDetail", settings);
  return settings;
}
