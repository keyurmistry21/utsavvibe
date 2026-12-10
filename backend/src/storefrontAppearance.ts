import { z } from "zod";
import {
  headingLevels, storefrontBodySize, storefrontColors, storefrontFonts, storefrontHeadingSize,
  storefrontHexColor, type StorefrontAppearance,
} from "../../shared/storefrontAppearance.js";
import { getSetting, putSetting } from "./appSettings.js";

const hex = z.string().regex(storefrontHexColor, "Use a six-digit hex color").transform((value) => value.toLowerCase()).optional();
const family = z.enum(Object.keys(storefrontFonts) as (keyof typeof storefrontFonts)[]).optional();
const heading = z.strictObject({
  color: hex,
  family,
  size: z.number().int().min(storefrontHeadingSize.min).max(storefrontHeadingSize.max).optional(),
}).optional();

export const storefrontAppearanceInput = z.strictObject({
  ...Object.fromEntries(Object.keys(storefrontColors).map((key) => [key, hex])),
  bodySize: z.number().int().min(storefrontBodySize.min).max(storefrontBodySize.max).optional(),
  bodyFamily: family,
  headingColor: hex,
  headingFamily: family,
  ...Object.fromEntries(headingLevels.map((level) => [level, heading])),
});

export async function loadStorefrontAppearance(): Promise<StorefrontAppearance> {
  const parsed = storefrontAppearanceInput.safeParse(await getSetting("storefrontAppearance"));
  return parsed.success ? parsed.data : {};
}

export async function saveStorefrontAppearance(input: unknown) {
  const appearance = storefrontAppearanceInput.parse(input);
  await putSetting("storefrontAppearance", appearance);
  return appearance;
}
