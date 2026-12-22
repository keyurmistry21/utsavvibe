import { prisma, parseJson } from "./db.js";

// Every permission is "<area>.<action>". `manage` includes `view` for that area.
const COLLECTION_ACTIONS = [
  ["collections.create", "Create collections"],
  ["collections.edit", "Edit collections, visibility and product membership"],
  ["collections.delete", "Delete collections"],
] as const;

const APPOINTMENT_ACTIONS = [
  ["appointments.view", "View pickup hours, time slots and customer appointments"],
  ["appointments.create", "Add pickup hours"],
  ["appointments.edit", "Change or remove hours, adjust booking limits and cancel appointments"],
  ["appointments.export", "Export appointments to CSV"],
] as const;

export const PERMISSION_GROUPS = [
  { group: "Orders", items: [["orders.view", "View orders and draft orders"], ["orders.create", "Create draft orders and make in-store sales"], ["orders.manage", "Edit orders, take payment, fulfil, edit tracking, email customers"], ["orders.cancel", "Cancel orders"], ["orders.refund", "Refund orders"], ["orders.export", "Export orders to CSV"]] },
  { group: "Products and inventory", items: [["products.view", "View products and stock"], ["products.manage", "Create and edit products, prices, stock, images, barcodes"], ["products.delete", "Delete products"], ["products.export", "Export products to CSV"], ["collections.view", "View collections under Products"], ...COLLECTION_ACTIONS] },
  { group: "Product reviews", items: [["reviews.view", "See customer reviews"], ["reviews.manage", "Approve, hide, show and delete customer reviews"]] },
  { group: "Customers", items: [["customers.view", "View customers"], ["customers.create", "Add new customers"], ["customers.manage", "Edit customers and import them"], ["customers.export", "Export customers to CSV"]] },
  { group: "Gift cards", items: [["gift_cards.view", "View gift cards and balances"], ["gift_cards.manage", "Issue, adjust and disable gift cards"]] },
  { group: "Expenses", items: [["expenses.view", "View expenses"], ["expenses.manage", "Add, edit and delete expenses"]] },
  { group: "Earnings and reports", items: [["analytics.view", "View earnings, sales reports and the Home numbers"]] },
  { group: "Markets", items: [["markets.view", "View markets (tax and shipping settings)"], ["markets.manage", "Manage markets, tax rates and shipping rates"]] },
  { group: "Discounts, marketing and campaigns", items: [["marketing.view", "View discounts, marketing and campaigns"], ["integrations.manage", "Change discounts, product feeds, abandoned-checkout emails, campaigns, API keys and webhooks"]] },
  { group: "Online store", items: [["online_store.view", "View pages, menus and storefront preferences"], ["online_store.manage", "Manage pages, menus and storefront preferences"]] },
  { group: "Book Appointment", items: APPOINTMENT_ACTIONS },
  { group: "Settings", items: [["settings.manage", "Locations, email, policies and store settings"]] },
  { group: "Staff", items: [["users.manage", "Add and remove staff, reset passwords, manage roles, locations, markets and permissions"]] },
] as const;

export const ALL_PERMISSIONS: string[] = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i[0]));
const VALID = new Set(ALL_PERMISSIONS);
export const validPermissions = (p: string[]) => p.every((x) => VALID.has(x));

export const OWNER = "Owner";

// Store Manager and Seller follow the access document: three working roles, with Owner as the Super Admin.
const DEFAULT_ROLES: { name: string; description: string; permissions: string[]; ownOrdersOnly?: boolean }[] = [
  { name: "Store Manager", description: "Runs the day-to-day work of the locations and markets assigned to them.", permissions: ["orders.view", "orders.create", "orders.manage", "products.view", "products.manage", "collections.view", "collections.create", "collections.edit", "collections.delete", "reviews.manage", "customers.view", "customers.create", "customers.manage", "expenses.view", "expenses.manage", "analytics.view", "markets.view", "marketing.view", "online_store.view", "gift_cards.view"] },
  { name: "Seller", description: "Sells in store and sees only the orders they created.", permissions: ["orders.view", "orders.create", "products.view", "customers.view", "customers.create"], ownOrdersOnly: true },
  { name: "Administrator", description: "Everything except managing staff and roles.", permissions: ALL_PERMISSIONS.filter((p) => p !== "users.manage") },
  { name: "Fulfilment", description: "Pick, pack and ship orders.", permissions: ["orders.view", "orders.create", "orders.manage", "customers.view", "products.view", "expenses.manage"] },
  { name: "Catalog manager", description: "Products, prices, stock and barcodes.", permissions: ["products.view", "products.manage", "products.delete", "products.export", "collections.view", "collections.create", "collections.edit", "collections.delete", "reviews.manage"] },
  { name: "Content editor", description: "Online store pages and menus only.", permissions: ["online_store.view", "online_store.manage"] },
  { name: "Support", description: "Look up orders and look after customers.", permissions: ["orders.view", "customers.view", "customers.create", "customers.manage", "products.view"] },
];

type RoleLike = { name: string; isSystem: boolean; permissions: string; ownOrdersOnly?: boolean; denied?: string } | null | undefined;
/** `denied` = permissions switched to Deny for this person: they beat anything a role or a bigger permission (manage) would imply. */
export type Perms = { owner: boolean; set: Set<string>; denied: Set<string> };

export function permsOf(role: RoleLike): Perms {
  if (!role) return { owner: false, set: new Set(), denied: new Set() };
  if (role.isSystem && role.name === OWNER) return { owner: true, set: new Set(ALL_PERMISSIONS), denied: new Set() };
  return { owner: false, set: new Set(parseJson<string[]>(role.permissions, []).filter((p) => VALID.has(p))), denied: new Set(parseJson<string[]>(role.denied ?? "[]", [])) };
}

/** `manage` implies `view`. */
export function has(p: Perms, perm: string) {
  if (p.owner) return true;
  if (p.denied.has(perm)) return false; // an explicit Deny wins over "manage implies view/create"
  if (p.set.has(perm)) return true;
  if (perm.endsWith(".view") && p.set.has(perm.replace(/\.view$/, ".manage"))) return true;
  if (perm === "orders.create") return p.set.has("orders.manage");
  if (perm === "customers.create") return p.set.has("customers.manage");
  if (perm === "marketing.view") return p.set.has("integrations.manage");
  return false;
}

/** The role with one person's own additions and removals applied. Owners are never limited. */
export function withOverrides<R extends NonNullable<RoleLike>>(role: R, grants: string | null | undefined, revokes: string | null | undefined): R {
  if (role.isSystem && role.name === OWNER) return role;
  const set = new Set(parseJson<string[]>(role.permissions, []));
  for (const g of parseJson<string[]>(grants ?? "[]", [])) if (VALID.has(g)) set.add(g);
  for (const r of parseJson<string[]>(revokes ?? "[]", [])) set.delete(r);
  return { ...role, permissions: JSON.stringify([...set]), denied: JSON.stringify(parseJson<string[]>(revokes ?? "[]", []).filter((x) => VALID.has(x))) };
}
/** Sellers (roles marked "own orders only") only see orders they created. */
export const ownOrdersOnly = (role: RoleLike) => !!role && !permsOf(role).owner && !!role.ownOrdersOnly;

/** Run on startup. Never overwrites roles an owner has edited, except the locked Owner role. Pre-existing admins become Owners. */
export async function ensureRoles() {
  await prisma.role.upsert({
    where: { name: OWNER },
    create: { name: OWNER, description: "Full access. Cannot be changed.", permissions: JSON.stringify(ALL_PERMISSIONS), isSystem: true },
    update: { permissions: JSON.stringify(ALL_PERMISSIONS), isSystem: true },
  });
  for (const r of DEFAULT_ROLES) {
    if (!(await prisma.role.findUnique({ where: { name: r.name } }))) await prisma.role.create({ data: { name: r.name, description: r.description, permissions: JSON.stringify(r.permissions), ownOrdersOnly: !!r.ownOrdersOnly } });
  }
  // One time: roles that could already manage an area keep every action they had before the finer permissions existed.
  if (!(await prisma.setting.findUnique({ where: { key: "permsSplit.v1" } }))) {
    const extra: Record<string, string[]> = { "orders.manage": ["orders.create", "orders.cancel", "orders.refund", "orders.export"], "products.manage": ["products.delete", "products.export"], "customers.manage": ["customers.create", "customers.export"], "integrations.manage": ["marketing.view"], "markets.manage": ["markets.view"], "online_store.manage": ["online_store.view"] };
    for (const role of await prisma.role.findMany({ where: { isSystem: false } })) {
      const set = new Set(parseJson<string[]>(role.permissions, []));
      for (const [k, add] of Object.entries(extra)) if (set.has(k)) add.forEach((x) => set.add(x));
      if (["Store Manager", "Seller"].includes(role.name)) continue; // the new defaults are exactly as documented
      await prisma.role.update({ where: { id: role.id }, data: { permissions: JSON.stringify([...set]) } });
    }
    await prisma.setting.upsert({ where: { key: "permsSplit.v1" }, create: { key: "permsSplit.v1", value: "1" }, update: { value: "1" } });
  }
  // One time: reviews got their own permission. Roles that could edit products keep moderating reviews, roles that could see products keep seeing them.
  if (!(await prisma.setting.findUnique({ where: { key: "permsSplit.v2" } }))) {
    for (const role of await prisma.role.findMany({ where: { isSystem: false } })) {
      const set = new Set(parseJson<string[]>(role.permissions, []));
      if (role.name === "Seller") continue; // sellers get review access only if an owner switches it on
      if (set.has("products.manage")) set.add("reviews.manage"); else if (set.has("products.view")) set.add("reviews.view");
      await prisma.role.update({ where: { id: role.id }, data: { permissions: JSON.stringify([...set]) } });
    }
    await prisma.setting.upsert({ where: { key: "permsSplit.v2" }, create: { key: "permsSplit.v2", value: "1" }, update: { value: "1" } });
  }
  // Preserve collection access previously granted or denied through products.manage.
  await prisma.$transaction(async (tx) => {
    const key = "permsSplit.v3";
    const migration = await tx.setting.createMany({ data: { key, value: "1" }, skipDuplicates: true });
    if (!migration.count) return;
    const actions = COLLECTION_ACTIONS.map(([permission]) => permission);
    const extend = (permissions: string[]) => JSON.stringify([...new Set([...permissions, ...actions])]);
    for (const role of await tx.role.findMany({ where: { isSystem: false } })) {
      const permissions = parseJson<string[]>(role.permissions, []);
      if (permissions.includes("products.manage")) {
        await tx.role.update({ where: { id: role.id }, data: { permissions: extend(permissions) } });
      }
    }
    const staff = await tx.adminUser.findMany({
      where: { OR: [{ permissionGrants: { not: null } }, { permissionRevokes: { not: null } }] },
      select: { id: true, permissionGrants: true, permissionRevokes: true },
    });
    for (const person of staff) {
      const grants = parseJson<string[]>(person.permissionGrants ?? "[]", []);
      const revokes = parseJson<string[]>(person.permissionRevokes ?? "[]", []);
      if (!grants.includes("products.manage") && !revokes.includes("products.manage")) continue;
      const denied = revokes.includes("products.manage");
      await tx.adminUser.update({
        where: { id: person.id },
        data: {
          ...(denied ? { permissionRevokes: extend(revokes) } : { permissionGrants: extend(grants) }),
        },
      });
    }
  });
  // Keep existing collection managers' access when separating the menu from product access.
  await prisma.$transaction(async (tx) => {
    const migration = await tx.setting.createMany({ data: { key: "permsSplit.v4", value: "1" }, skipDuplicates: true });
    if (!migration.count) return;
    const withView = (raw: string) => {
      const permissions = parseJson<string[]>(raw, []);
      if (!permissions.includes("collections.view") && COLLECTION_ACTIONS.some(([key]) => permissions.includes(key))) {
        return JSON.stringify([...permissions, "collections.view"]);
      }
    };
    for (const role of await tx.role.findMany({ where: { isSystem: false } })) {
      const permissions = withView(role.permissions);
      if (permissions) await tx.role.update({ where: { id: role.id }, data: { permissions } });
    }
    for (const user of await tx.adminUser.findMany({ select: { id: true, permissionGrants: true } })) {
      const permissionGrants = withView(user.permissionGrants ?? "[]");
      if (permissionGrants) await tx.adminUser.update({ where: { id: user.id }, data: { permissionGrants } });
    }
  });
  // Preserve appointment access previously granted or denied through settings.manage.
  await prisma.$transaction(async (tx) => {
    const key = "permsSplit.appointments.v1";
    const migration = await tx.setting.createMany({ data: { key, value: "1" }, skipDuplicates: true });
    if (!migration.count) return;
    const actions = APPOINTMENT_ACTIONS.map(([permission]) => permission);
    const extend = (permissions: string[]) => JSON.stringify([...new Set([...permissions, ...actions])]);
    for (const role of await tx.role.findMany({ where: { isSystem: false } })) {
      const permissions = parseJson<string[]>(role.permissions, []);
      if (permissions.includes("settings.manage")) {
        await tx.role.update({ where: { id: role.id }, data: { permissions: extend(permissions) } });
      }
    }
    const staff = await tx.adminUser.findMany({
      where: { OR: [{ permissionGrants: { not: null } }, { permissionRevokes: { not: null } }] },
      select: { id: true, permissionGrants: true, permissionRevokes: true },
    });
    for (const person of staff) {
      const grants = parseJson<string[]>(person.permissionGrants ?? "[]", []);
      const revokes = parseJson<string[]>(person.permissionRevokes ?? "[]", []);
      if (!grants.includes("settings.manage") && !revokes.includes("settings.manage")) continue;
      const denied = revokes.includes("settings.manage");
      await tx.adminUser.update({
        where: { id: person.id },
        data: {
          ...(denied ? { permissionRevokes: extend(revokes) } : { permissionGrants: extend(grants) }),
        },
      });
    }
  });
  const owner = await prisma.role.findUniqueOrThrow({ where: { name: OWNER } });
  await prisma.adminUser.updateMany({ where: { roleId: null }, data: { roleId: owner.id } });
}
