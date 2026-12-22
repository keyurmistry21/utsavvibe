import { Router, type Request } from "express";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db.js";
import { actor, assertLocationAllowed } from "../auth.js";
import { assertCatalogMarket, catalogAccess, catalogProductWhere } from "../catalogAccess.js";
import { audit } from "../audit.js";
import { imageUrls } from "../storage.js";
import { activeLocationsForMarket, adjustLocationStock, adjustStock, assignUnassigned, logMovement, marketOfLocation, restoreMovement, restorePriceChange } from "../stock.js";

// Stock by location (warehouse, shop): counts, adjustments, assigning legacy per-market stock, and transfers between locations.
export const inventoryRouter = Router();
const bad = (msg: string, status = 400) => Object.assign(new Error(msg), { status });

async function inventoryLocation(db: Prisma.TransactionClient, req: Request, marketIds: string[] | null, locationId: string) {
  assertLocationAllowed(req, locationId);
  const location = await db.location.findUnique({ where: { id: locationId } });
  if (!location) throw bad("unknown location");
  const marketId = await marketOfLocation(db, location);
  if (marketIds) {
    if (!marketId || !location.active) throw bad("Location is outside your assigned markets", 403);
    assertCatalogMarket(marketIds, marketId);
  }
  return { location, marketId };
}

async function assertInventoryVariants(db: Prisma.TransactionClient, marketIds: string[] | null, marketId: string | null, variantIds: string[]) {
  if (!marketIds) return;
  if (!marketId) throw bad("Choose a market");
  assertCatalogMarket(marketIds, marketId);
  const ids = [...new Set(variantIds)];
  const count = await db.variant.count({
    where: { id: { in: ids }, product: { status: { not: "archived" }, ...catalogProductWhere([marketId]) } },
  });
  if (count !== ids.length) throw bad("Product not found in this market", 404);
}

// One row per variant: count at each visible location, units with no location yet, and the total.
// Locations are grouped Market → Region (state/province) → Location, so the same places carry price, tax and stock.
inventoryRouter.get("/", async (req, res) => {
  const { marketIds, locationIds } = await catalogAccess(req);
  const allLocs = await prisma.location.findMany({
    where: { active: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }],
  });
  const marketOf = new Map(await Promise.all(allLocs.map(async (l) => [l.id, await marketOfLocation(prisma, l)] as const)));
  const locs = allLocs.filter((l) => {
    const marketId = marketOf.get(l.id);
    return (!locationIds || locationIds.includes(l.id)) && (!marketIds || (marketId && marketIds.includes(marketId)));
  });
  const q = String(req.query.q ?? "").trim();
  const variants = await prisma.variant.findMany({
    where: { product: { ...catalogProductWhere(marketIds), status: { not: "archived" }, ...(q ? { title: { contains: q } } : {}) } },
    include: {
      product: { select: { id: true, title: true, trackInventory: true, markets: { select: { marketId: true } }, images: { orderBy: { position: "asc" }, take: 1, select: { id: true } } } },
      levels: marketIds ? { where: { marketId: { in: marketIds } } } : true,
    },
    orderBy: [{ product: { title: "asc" } }, { title: "asc" }, { id: "asc" }],
  });
  // Fetch matching stock in batches and index it by variant before calculating quantities.
  const variantIds = variants.map((variant) => variant.id);
  const stockByVariant = new Map<string, { locationId: string; quantity: number }[]>();
  for (let start = 0; start < variantIds.length; start += 1000) {
    const stock = await prisma.locationStock.findMany({ where: { variantId: { in: variantIds.slice(start, start + 1000) } } });
    for (const level of stock) {
      const levels = stockByVariant.get(level.variantId);
      if (levels) levels.push(level);
      else stockByVariant.set(level.variantId, [level]);
    }
  }
  const rows = variants.map((v) => {
    const mine = stockByVariant.get(v.id) ?? [];
    const byLocation: Record<string, number> = {};
    const productMarkets = new Set(v.product.markets.map(({ marketId }) => marketId));
    for (const l of locs) {
      if (marketIds && !productMarkets.has(marketOf.get(l.id) ?? "")) continue;
      byLocation[l.id] = mine.find((s) => s.locationId === l.id)?.quantity ?? 0;
    }
    // unassigned = market counts minus what the locations of that market hold (per market, and in total)
    let unassigned = 0;
    const unassignedByMarket: Record<string, number> = {};
    for (const lv of v.levels) {
      if (marketIds && !productMarkets.has(lv.marketId)) continue;
      const free = Math.max(0, lv.quantity - mine.filter((s) => marketOf.get(s.locationId) === lv.marketId).reduce((a, s) => a + s.quantity, 0));
      if (free > 0) unassignedByMarket[lv.marketId] = free;
      unassigned += free;
    }
    const total = marketIds ? Object.values(byLocation).reduce((sum, quantity) => sum + quantity, unassigned) : v.inventory;
    const imgId = v.imageId ?? v.product.images[0]?.id;
    return { variantId: v.id, productId: v.product.id, thumbUrl: imgId ? imageUrls(imgId).thumbUrl : null, product: v.product.title, variant: v.title === "Default" ? "" : v.title, sku: v.sku, tracked: v.product.trackInventory, byLocation, unassigned, unassignedByMarket, total };
  });
  const markets = await prisma.market.findMany({ where: { active: true }, include: { regions: true }, orderBy: { code: "asc" } });
  const mk = new Map(markets.map((m) => [m.id, m]));
  res.json({
    locations: locs.map((l) => { const mid = marketOf.get(l.id) ?? null; const m = mid ? mk.get(mid) : undefined; return { id: l.id, name: l.name, marketId: mid, marketCode: m?.code ?? "", marketName: m?.name ?? "", regionCode: l.regionCode, regionName: l.regionCode ? m?.regions.find((r) => r.code === l.regionCode)?.name ?? l.regionCode : "", isDefault: l.isDefault }; }),
    rows,
  });
});

// Receive new stock at a location (+) or write stock off (-).
inventoryRouter.post("/adjust", async (req, res) => {
  const d = z.object({ variantId: z.string(), locationId: z.string().optional(), marketId: z.string().optional(), delta: z.number().int().min(-100000).max(100000).refine((n) => n !== 0, "Enter a quantity"), reason: z.string().trim().max(200).default("") }).parse(req.body);
  const { marketIds } = await catalogAccess(req);
  if (d.locationId) {
    const locationId = d.locationId;
    await prisma.$transaction(async (tx) => {
      const { marketId } = await inventoryLocation(tx, req, marketIds, locationId);
      await assertInventoryVariants(tx, marketIds, marketId, [d.variantId]);
      await adjustLocationStock(tx, d.variantId, locationId, d.delta);
      await logMovement(tx, { variantId: d.variantId, locationId, marketId, delta: d.delta, source: "inventory", reason: d.reason, actorEmail: actor(req).email });
    });
    await audit(req, "stock_adjusted", `${d.delta > 0 ? "+" : ""}${d.delta} at location ${d.locationId} (${d.reason || "no reason"})`);
    return void res.json({ ok: true });
  }
  // no location: change the part of a market's count that is not at any location (it can only go down to zero)
  if (!d.marketId) throw bad("Choose a location or a market");
  const mk = await prisma.market.findUnique({ where: { id: d.marketId } });
  if (!mk) throw bad("unknown market");
  await prisma.$transaction(async (tx) => {
    await assertInventoryVariants(tx, marketIds, mk.id, [d.variantId]);
    const level = (await tx.inventoryLevel.findUnique({ where: { variantId_marketId: { variantId: d.variantId, marketId: d.marketId! } } }))?.quantity ?? 0;
    const locs = await tx.location.findMany({ where: { active: true }, select: { id: true, marketId: true, country: true } });
    const ids: string[] = [];
    for (const l of locs) if ((await marketOfLocation(tx, l)) === d.marketId) ids.push(l.id);
    const placed = (await tx.locationStock.aggregate({ _sum: { quantity: true }, where: { variantId: d.variantId, locationId: { in: ids } } }))._sum.quantity ?? 0;
    const free = Math.max(0, level - placed);
    if (free + d.delta < 0) throw bad(`Only ${free} not at any location`, 409);
    await adjustStock(tx, d.variantId, d.marketId!, d.delta);
    await logMovement(tx, { variantId: d.variantId, marketId: d.marketId, delta: d.delta, source: "inventory", reason: d.reason || "Not at any location", actorEmail: actor(req).email });
  });
  await audit(req, "stock_adjusted", `${d.delta > 0 ? "+" : ""}${d.delta} not at any location in ${mk.code}`);
  res.json({ ok: true });
});

// Put stock that was counted per market (before locations existed) onto a location.
inventoryRouter.post("/assign", async (req, res) => {
  const d = z.object({ variantId: z.string(), locationId: z.string(), quantity: z.number().int().min(1).max(100000) }).parse(req.body);
  const { marketIds } = await catalogAccess(req);
  await prisma.$transaction(async (tx) => {
    const { marketId } = await inventoryLocation(tx, req, marketIds, d.locationId);
    await assertInventoryVariants(tx, marketIds, marketId, [d.variantId]);
    await assignUnassigned(tx, d.variantId, d.locationId, d.quantity);
  });
  res.json({ ok: true });
});

// One click for stores moving to locations: everything unassigned in this location's market goes onto this location.
inventoryRouter.post("/assign-all", async (req, res) => {
  const d = z.object({ locationId: z.string() }).parse(req.body);
  const { marketIds } = await catalogAccess(req);
  const { moved, location } = await prisma.$transaction(async (tx) => {
    const { location, marketId } = await inventoryLocation(tx, req, marketIds, d.locationId);
    if (!marketId) throw bad("That location has no market");
    const levels = await tx.inventoryLevel.findMany({
      where: {
        marketId, quantity: { gt: 0 },
        ...(marketIds && { variant: { product: { status: { not: "archived" }, ...catalogProductWhere([marketId]) } } }),
      },
    });
    const activeLocations = await activeLocationsForMarket(tx, marketId);
    const locationIds = activeLocations.map(({ id }) => id);
    let moved = 0;
    for (const level of levels) {
      const held = (await tx.locationStock.aggregate({
        where: { variantId: level.variantId, locationId: { in: locationIds } },
        _sum: { quantity: true },
      }))._sum.quantity ?? 0;
      const free = level.quantity - held;
      if (free <= 0) continue;
      await assignUnassigned(tx, level.variantId, d.locationId, free);
      moved += free;
    }
    return { moved, location };
  });
  await audit(req, "stock_assigned_all", `${moved} units to ${location.name}`);
  res.json({ moved });
});

// ---- history: every manual stock change, with a way to put a wrong one back ----
inventoryRouter.get("/history", async (req, res) => {
  const access = await catalogAccess(req);
  const { market, locationId } = z.object({ market: z.string().optional(), locationId: z.string().optional() }).parse(req.query);
  let marketIds = access.marketIds;
  if (market) {
    const selected = await prisma.market.findUnique({ where: { code: market }, select: { id: true } });
    if (!selected || (marketIds && !marketIds.includes(selected.id))) return res.json([]);
    marketIds = [selected.id];
  }
  const locationIds = access.locationIds;
  if (locationId && locationIds && !locationIds.includes(locationId)) return res.json([]);
  const locations = await prisma.location.findMany({ select: { id: true, name: true, active: true, marketId: true, country: true } });
  let movementScope: Prisma.StockMovementWhereInput | undefined;
  if (marketIds) {
    const allowedMarkets = new Set(marketIds);
    const allowedLocations = (await Promise.all(locations.filter((location) => location.active && (!locationIds || locationIds.includes(location.id))).map(async (location) => ({
      id: location.id, marketId: await marketOfLocation(prisma, location),
    })))).filter((location) => location.marketId && allowedMarkets.has(location.marketId)).map(({ id }) => id);

    movementScope = {
      OR: [
        { locationId: { in: allowedLocations }, OR: [{ marketId: null }, { marketId: { in: marketIds } }] },
        // Staff assigned to specific locations only see history recorded at those locations.
        ...(locationIds ? [] : [{ locationId: null, marketId: { in: marketIds } }]),
      ],
    };
  }
  if (locationId) movementScope = { AND: [movementScope ?? {}, { locationId }] };
  const [moves, prices, markets] = await Promise.all([
    prisma.stockMovement.findMany({ where: movementScope, orderBy: { createdAt: "desc" }, take: 200 }),
    locationId || locationIds ? [] : prisma.priceChange.findMany({
      where: marketIds ? { marketId: { in: marketIds } } : undefined,
      orderBy: { createdAt: "desc" }, take: 200,
    }),
    prisma.market.findMany({ select: { id: true, code: true, currency: true } }),
  ]);
  const variants = await prisma.variant.findMany({ where: { id: { in: [...new Set([...moves.map((r) => r.variantId), ...prices.map((r) => r.variantId)])] } }, select: { id: true, title: true, product: { select: { id: true, title: true } } } });
  const vmap = new Map(variants.map((v) => [v.id, v]));
  const locs = new Map(locations.map((l) => [l.id, l.name]));
  const mkts = new Map(markets.map((m) => [m.id, m]));
  const who = (variantId: string) => { const v = vmap.get(variantId); return { productId: v?.product.id ?? null, product: v?.product.title ?? "(deleted product)", variant: !v || v.title === "Default" ? "" : v.title }; };
  const rows = [
    ...moves.map((r) => ({ kind: "stock" as const, id: r.id, createdAt: r.createdAt, delta: r.delta, source: r.source, reason: r.reason, actorEmail: r.actorEmail, reverted: !!r.revertedAt, ...who(r.variantId), where: r.locationId ? locs.get(r.locationId) ?? "?" : r.marketId ? mkts.get(r.marketId)?.code ?? "?" : "" })),
    ...prices.map((r) => ({ kind: "price" as const, id: r.id, createdAt: r.createdAt, delta: 0, source: r.source, reason: "", actorEmail: r.actorEmail, reverted: !!r.revertedAt, ...who(r.variantId), where: mkts.get(r.marketId)?.code ?? "?", currency: mkts.get(r.marketId)?.currency ?? "", oldAmount: r.oldAmount, newAmount: r.newAmount })),
  ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 200);
  res.json(rows);
});

inventoryRouter.post("/history/:id/restore", async (req, res) => {
  const kind = req.query.kind === "price" ? "price" : "stock";
  const { marketIds, locationIds } = await catalogAccess(req);
  const marketHistoryDenied = () => bad("You can only restore changes recorded at your assigned locations", 403);
  if (kind === "price" && locationIds) throw marketHistoryDenied();
  await prisma.$transaction(async (tx) => {
    if (kind === "price") {
      const change = await tx.priceChange.findUnique({ where: { id: req.params.id } });
      if (!change) throw bad("That change was not found", 404);
      await assertInventoryVariants(tx, marketIds, change.marketId, [change.variantId]);
      await restorePriceChange(tx, change.id, actor(req).email);
      return;
    }
    const move = await tx.stockMovement.findUnique({ where: { id: req.params.id } });
    if (!move) throw bad("That change was not found", 404);
    if (!move.locationId && locationIds) throw marketHistoryDenied();
    if (move.marketId) assertCatalogMarket(marketIds, move.marketId);
    const marketId = move.locationId ? (await inventoryLocation(tx, req, marketIds, move.locationId)).marketId : move.marketId;
    await assertInventoryVariants(tx, marketIds, marketId, [move.variantId]);
    await restoreMovement(tx, move.id, actor(req).email);
  });
  await audit(req, kind === "price" ? "price_change_restored" : "stock_change_restored", req.params.id);
  res.json({ ok: true });
});

// ---- transfers ----
const include = { items: true } as const;
inventoryRouter.get("/transfers", async (req, res) => {
  const { marketIds, locationIds } = await catalogAccess(req);
  const { market, locationId } = z.object({ market: z.string().optional(), locationId: z.string().optional() }).parse(req.query);
  let markets = marketIds;
  if (market) {
    const selected = await prisma.market.findUnique({ where: { code: market }, select: { id: true } });
    if (!selected || (marketIds && !marketIds.includes(selected.id))) return res.json([]);
    markets = [selected.id];
  }
  const locations = await prisma.location.findMany({ select: { id: true, name: true, marketId: true, country: true } });
  let scope: string[] | null = null;
  if (markets || locationIds || locationId) {
    // The same endpoint must satisfy both the sidebar selection and staff access.
    const candidates = locations.filter((l) => (!locationId || l.id === locationId) && (!locationIds || locationIds.includes(l.id)));
    const allowed = markets ? new Set(markets) : null;
    const matches = await Promise.all(candidates.map(async (l) => !allowed || allowed.has(await marketOfLocation(prisma, l) ?? "")));
    scope = candidates.filter((_, index) => matches[index]).map((l) => l.id);
    if (!scope.length) return res.json([]);
  }
  const rows = await prisma.stockTransfer.findMany({ where: scope ? { OR: [{ fromLocationId: { in: scope } }, { toLocationId: { in: scope } }] } : {}, include, orderBy: { createdAt: "desc" }, take: 100 });
  const names = new Map(locations.map((l) => [l.id, l.name]));
  res.json(rows.map((t) => ({ ...t, fromName: names.get(t.fromLocationId) ?? "?", toName: names.get(t.toLocationId) ?? "?" })));
});

inventoryRouter.post("/transfers", async (req, res) => {
  const d = z.object({ fromLocationId: z.string(), toLocationId: z.string(), note: z.string().trim().max(300).default(""), items: z.array(z.object({ variantId: z.string(), quantity: z.number().int().min(1).max(100000) })).min(1, "Add at least one item").max(100) }).parse(req.body);
  if (d.fromLocationId === d.toLocationId) throw bad("Choose two different locations");
  const { marketIds } = await catalogAccess(req);
  const merged = new Map<string, number>();
  for (const i of d.items) merged.set(i.variantId, (merged.get(i.variantId) ?? 0) + i.quantity);
  const t = await prisma.$transaction(async (tx) => {
    const { marketId } = await inventoryLocation(tx, req, marketIds, d.fromLocationId);
    await assertInventoryVariants(tx, marketIds, marketId, [...merged.keys()]);
    const lines = [];
    for (const [variantId, quantity] of merged) {
      const v = await tx.variant.findUnique({ where: { id: variantId }, select: { title: true, product: { select: { title: true } } } });
      if (!v) throw bad("Unknown item");
      await adjustLocationStock(tx, variantId, d.fromLocationId, -quantity); // throws 409 when the source holds fewer
      lines.push({ variantId, quantity, title: v.title === "Default" ? v.product.title : `${v.product.title} — ${v.title}` });
    }
    return tx.stockTransfer.create({ data: { fromLocationId: d.fromLocationId, toLocationId: d.toLocationId, note: d.note, createdByEmail: actor(req).email, items: { create: lines } }, include });
  });
  await audit(req, "stock_transfer_created", `${merged.size} item(s) ${d.fromLocationId} -> ${d.toLocationId}`);
  res.status(201).json(t);
});

inventoryRouter.post("/transfers/:id/receive", async (req, res) => {
  const t = await prisma.stockTransfer.findUnique({ where: { id: req.params.id }, include });
  if (!t) throw bad("not found", 404);
  const { marketIds } = await catalogAccess(req);
  await prisma.$transaction(async (tx) => {
    const { marketId } = await inventoryLocation(tx, req, marketIds, t.toLocationId);
    await assertInventoryVariants(tx, marketIds, marketId, t.items.map(({ variantId }) => variantId));
    if (t.status !== "in_transit") throw bad("This transfer is already " + t.status, 409);
    const flip = await tx.stockTransfer.updateMany({ where: { id: t.id, status: "in_transit" }, data: { status: "received", receivedAt: new Date() } });
    if (!flip.count) throw bad("This transfer was just updated by someone else", 409);
    for (const i of t.items) await adjustLocationStock(tx, i.variantId, t.toLocationId, i.quantity);
  });
  await audit(req, "stock_transfer_received", t.id);
  res.json({ ok: true });
});

// Cancelling puts the units back where they came from.
inventoryRouter.post("/transfers/:id/cancel", async (req, res) => {
  const t = await prisma.stockTransfer.findUnique({ where: { id: req.params.id }, include });
  if (!t) throw bad("not found", 404);
  const { marketIds } = await catalogAccess(req);
  await prisma.$transaction(async (tx) => {
    const { marketId } = await inventoryLocation(tx, req, marketIds, t.fromLocationId);
    await assertInventoryVariants(tx, marketIds, marketId, t.items.map(({ variantId }) => variantId));
    if (t.status !== "in_transit") throw bad("This transfer is already " + t.status, 409);
    const flip = await tx.stockTransfer.updateMany({ where: { id: t.id, status: "in_transit" }, data: { status: "cancelled" } });
    if (!flip.count) throw bad("This transfer was just updated by someone else", 409);
    for (const i of t.items) await adjustLocationStock(tx, i.variantId, t.fromLocationId, i.quantity);
  });
  await audit(req, "stock_transfer_cancelled", t.id);
  res.json({ ok: true });
});
