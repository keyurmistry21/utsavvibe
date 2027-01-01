export const features = {
  home: "Homepage", products: "Product pages", prices: "Product prices (required for checkout)",
  cart: "View cart", add: "Add or increase quantity", remove: "Remove or decrease quantity",
  checkout: "Checkout", order: "Place orders", coupon: "Apply discount codes",
  wishlist: "View wishlist", like: "Save to wishlist", unlike: "Remove from wishlist",
  review: "Write reviews", collections: "Collections", search: "Search", blog: "Blog",
  pages: "Custom pages", celebrations: "Celebrations", "book-appointment": "Book appointments",
  "track-order": "Track orders"
};
export type Feature = keyof typeof features;
export type Rules = Partial<Record<Feature, boolean>>;
export type Policy = {
  global: Rules; guest: Rules; member: Rules;
  mode: "hide" | "disable" | "login" | "denied" | "popup"; message: string;
};
export type Override = { rules: Rules; blocked: boolean; until: string; reason: string };
export const defaults: Policy = { global: {}, guest: {}, member: {}, mode: "popup", message: "Access to this feature is restricted." };
export const inherit: Override = { rules: {}, blocked: false, until: "", reason: "" };
export const keys = Object.keys(features) as Feature[];
export function resolveAccess(policy: Policy, member: boolean, personal = inherit, now = Date.now()) {
  const active = member && (!personal.until || Date.parse(personal.until) > now);
  const blocked = active && personal.blocked;
  const rules = member ? { ...policy.member, ...(active ? personal.rules : {}) } : policy.guest;
  const denied = keys.filter(k => blocked || policy.global[k] === false || rules[k] === false);
  return { member, blocked, denied, mode: policy.mode, message: policy.message };
}
export type Access = ReturnType<typeof resolveAccess>;
