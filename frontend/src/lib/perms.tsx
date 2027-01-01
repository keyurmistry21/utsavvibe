"use client";

import { createContext, useContext } from "react";
import type { AdminUser } from "./api";

const Ctx = createContext<AdminUser | null>(null);
export const PermsProvider = Ctx.Provider;

/** `can("orders.view")`: owners can do everything, and `x.manage` includes `x.view`. The server enforces the same rules; this only hides what you can't use. */
export function useCan() {
  const u = useContext(Ctx);
  const can = (perm: string) => !!u && (u.owner || (!u.denied?.includes(perm) && (u.permissions.includes(perm)
    || (perm.endsWith(".view") && u.permissions.includes(perm.replace(/\.view$/, ".manage")))
    || (perm === "orders.create" && u.permissions.includes("orders.manage"))
    || (perm === "customers.create" && u.permissions.includes("customers.manage"))
    || (perm === "marketing.view" && u.permissions.includes("integrations.manage")))));
  return { can, user: u };
}

// which permission each admin area needs (first matching prefix wins)
export const ROUTE_PERMS: [string, string][] = [
  ["/admin/sell", "orders.create"],
  ["/admin/orders/new", "orders.create"],
  ["/admin/orders", "orders.view"],
  ["/admin/existing-orders", "orders.view"],
  ["/admin/products/import", "products.manage"],
  ["/admin/products/scan", "products.manage"],
  ["/admin/inventory", "products.view"],
  ["/admin/reviews", "reviews.view"],
  ["/admin/products", "products.view"],
  ["/admin/collections", "collections.view"],
  ["/admin/gift-cards", "gift_cards.view"],
  ["/admin/customers", "customers.view"],
  ["/admin/markets", "markets.view"],
  ["/admin/expenses", "expenses.view"],
  ["/admin/analytics", "analytics.view"],
  ["/admin/online-store", "online_store.view"],
  ["/admin/marketing", "marketing.view"],
  ["/admin/campaigns", "marketing.view"],
  ["/admin/discounts", "marketing.view"],
  ["/admin/settings/apps", "integrations.manage"],
  ["/admin/settings/bring-it-back", "settings.manage"],
  ["/admin/settings/referrals", "settings.manage"],
  ["/admin/settings/prebook", "settings.manage"],
  ["/admin/settings/customer-permissions", "settings.manage"],
  ["/admin/settings/checkout", "settings.manage"],
  ["/admin/settings/users", "users.manage"],
  ["/admin/settings/roles", "users.manage"],
  ["/admin/settings/payments", "settings.manage"],
  ["/admin/settings/locations", "settings.manage"],
  ["/admin/settings/book-appointment", "appointments.view"],
  ["/admin/settings/policies", "settings.manage"],
  ["/admin/settings/general", "settings.manage"],
  ["/admin/settings/notifications", "settings.manage"],
];
