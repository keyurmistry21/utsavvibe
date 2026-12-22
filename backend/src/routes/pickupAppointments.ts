import { createHash } from "node:crypto";
import { Router, type RequestHandler } from "express";
import type { Prisma, Location } from "@prisma/client";
import { z } from "zod";
import { audit, auditOrder } from "../audit.js";
import { requirePerm, orderLimits, scopeCodes, scopeLocations } from "../auth.js";
import { parseJson, prisma } from "../db.js";
import { activeLocationsForMarket, marketOfLocation } from "../stock.js";
import { sign } from "../secrets.js";
import { loadNoticeOrder } from "../notices.js";
import { getOrderEmailTemplate, pickupConfirmationTemplate } from "../orderEmailTemplates.js";
import { sendOrderEmail } from "../orderEmails.js";
import {
  availabilityInput, capacityInput, hasPickupCapacity, isPickupSlotScheduled, pickupError as bad, pickupTransaction,
  removePickupAvailability, resolvePickupLocation, savePickupAvailability, slotCapacityFields,
  upcomingSlots, updatePickupSlotCapacity,
} from "../pickupAvailability.js";

export const pickupAdminRouter = Router();
export const pickupStoreRouter = Router();

const unavailable = () => bad("This pickup link is invalid or has expired. Contact the store for a new link.", 404);
const slotTaken = () => bad("That pickup time is no longer available. Please choose another slot.", 409);
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const items = { where: { physical: true }, select: { title: true, quantity: true } } as const;
const orderDetails = { items, customer: { select: { name: true, email: true, phone: true } }, market: { select: { code: true, active: true } } } as const;
const appointmentDetails = { order: { include: orderDetails } } as const;
type PickupOrder = Prisma.OrderGetPayload<{ include: typeof orderDetails }>;

function pickupAddress(location: Location) {
  return [location.name, location.line1, location.line2, location.city, location.region, location.postcode, location.country].filter(Boolean).join(", ");
}

function isOpenForPickup(order: PickupOrder) {
  return order.market.active && order.status === "open" && !order.archivedAt && !order.shippedAt && order.items.length > 0;
}

async function scopedLocations(req: Parameters<RequestHandler>[0]) {
  const locationIds = scopeLocations(req);
  const codes = scopeCodes(req);
  const locations = await prisma.location.findMany({
    where: locationIds ? { id: { in: locationIds } } : {},
    orderBy: { name: "asc" },
  });
  if (!codes) return locations;
  const markets = await prisma.market.findMany({ where: { code: { in: codes } }, select: { id: true } });
  const marketIds = new Set(markets.map(({ id }) => id));
  const assigned = await Promise.all(locations.map((location) => marketOfLocation(prisma, location)));
  return locations.filter((_, index) => marketIds.has(assigned[index] ?? ""));
}

// Appointment access follows the pickup location and market, independent of who sold the order.
function appointmentMarket(req: Parameters<RequestHandler>[0]): Prisma.OrderWhereInput {
  const codes = scopeCodes(req);
  return codes ? { market: { code: { in: codes } } } : {};
}

function orderScope(req: Parameters<RequestHandler>[0]): Prisma.OrderWhereInput {
  return { ...appointmentMarket(req), AND: orderLimits(req) as Prisma.OrderWhereInput[] };
}

pickupAdminRouter.get(["/", "/export"], async (req, res) => {
  if (req.path !== "/") requirePerm(req, "appointments.export");
  res.set("Cache-Control", "private, no-store");
  const locations = await scopedLocations(req);
  const locationIds = locations.map(({ id }) => id);
  const now = new Date();
  const earliestDate = new Date(+now - 86_400_000).toISOString().slice(0, 10);
  const [availability, slots, bookings] = await Promise.all([
    prisma.pickupAvailability.findMany({
      where: { locationId: { in: locationIds }, date: { gte: earliestDate } },
      orderBy: [{ date: "asc" }, { opensAt: "asc" }],
    }),
    prisma.pickupSlot.findMany({
      where: { locationId: { in: locationIds }, closedAt: null, endsAt: { gt: now } },
      orderBy: { startsAt: "asc" },
      select: slotCapacityFields,
    }),
    prisma.pickupAppointment.findMany({
      where: { locationId: { in: locationIds }, startsAt: { not: null }, order: appointmentMarket(req) },
      orderBy: [{ startsAt: "desc" }, { id: "asc" }],
      select: {
        id: true, locationId: true, name: true, email: true, phone: true, startsAt: true, endsAt: true,
        timeZone: true, address: true, cancelledAt: true,
        order: { select: { id: true, number: true, status: true, items } },
      },
    }),
  ]);
  // Only link to orders the staff member can open under the stricter Orders rules.
  const limits = orderLimits(req);
  const visibleOrders = limits.length && bookings.length && req.path === "/"
    ? new Set((await prisma.order.findMany({
        where: { id: { in: bookings.map((b) => b.order.id) }, ...orderScope(req) },
        select: { id: true },
      })).map(({ id }) => id))
    : null;
  res.json({
    locations: locations.map(({ id, name, active }) => ({ id, name, active })),
    availability,
    slots: slots.map(({ _count, ...slot }) => ({ ...slot, booked: _count.appointments })),
    bookings: bookings.map((b) => ({ ...b, orderInScope: !visibleOrders || visibleOrders.has(b.order.id) })),
  });
});

pickupAdminRouter.put("/availability", async (req, res) => {
  const { id, ...input } = availabilityInput.extend({ id: z.string().min(1).max(40).optional() }).parse(req.body);
  requirePerm(req, id ? "appointments.edit" : "appointments.create");
  const locations = await scopedLocations(req);
  if (!locations.some(({ id, active }) => id === input.locationId && active)) {
    throw bad("Choose an active pickup location.", 404);
  }
  const current = id ? await prisma.pickupAvailability.findUnique({ where: { id }, select: { id: true, locationId: true } }) : null;
  if (id && (!current || !locations.some(({ id }) => id === current.locationId))) throw bad("Pickup hours not found.", 404);
  const saved = await savePickupAvailability(input, current);
  await audit(req, "pickup_availability_saved", saved.id);
  res.json(saved);
});

pickupAdminRouter.delete("/availability/:id", async (req, res) => {
  requirePerm(req, "appointments.edit");
  const { id } = req.params;
  const availability = await prisma.pickupAvailability.findUnique({ where: { id } });
  if (!availability || !(await scopedLocations(req)).some((location) => location.id === availability.locationId)) throw bad("Pickup hours not found.", 404);
  await removePickupAvailability(id, availability.locationId);
  await audit(req, "pickup_availability_removed", id);
  res.json({ ok: true });
});

// Tabs open during the upgrade can still submit the earlier publishing form.
pickupAdminRouter.post("/slots", (req, res) => {
  requirePerm(req, "appointments.create");
  res.status(409).json({ error: "This form is out of date. Reload Book Appointment, then choose a pickup date and click Add pickup hours." });
});

pickupAdminRouter.patch("/slots/:id/capacity", async (req, res) => {
  requirePerm(req, "appointments.edit");
  const { id } = req.params;
  const { capacity } = z.object({ capacity: capacityInput }).parse(req.body);
  const slot = await prisma.pickupSlot.findUnique({ where: { id } });
  if (!slot || !(await scopedLocations(req)).some((location) => location.id === slot.locationId)) throw bad("Pickup slot not found.", 404);
  await updatePickupSlotCapacity(id, capacity);
  await audit(req, "pickup_slot_capacity_changed", id + ": " + capacity);
  res.json({ ok: true });
});

pickupAdminRouter.delete("/slots/:id", async (req, res) => {
  requirePerm(req, "appointments.edit");
  const { id } = req.params;
  const slot = await prisma.pickupSlot.findUnique({ where: { id } });
  if (!slot || !(await scopedLocations(req)).some((location) => location.id === slot.locationId)) throw bad("Pickup slot not found.", 404);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM PickupSlot WHERE id = ${id} FOR UPDATE`;
    if (await tx.pickupAppointment.count({ where: { slotId: id } })) {
      throw bad("Cancel the appointments before removing this slot.", 409);
    }
    await tx.pickupSlot.update({ where: { id }, data: { closedAt: new Date() } });
  }, pickupTransaction);
  await audit(req, "pickup_slot_removed", id);
  res.json({ ok: true });
});

pickupAdminRouter.post("/:id/cancel", async (req, res) => {
  requirePerm(req, "appointments.edit");
  const booking = await prisma.pickupAppointment.findFirst({
    where: { id: req.params.id, order: appointmentMarket(req), locationId: { in: (await scopedLocations(req)).map(({ id }) => id) } },
    select: { id: true, slotId: true, order: { select: { id: true, number: true } } },
  });
  if (!booking) throw bad("Pickup appointment not found.", 404);
  if (booking.slotId) {
    await prisma.pickupAppointment.updateMany({
      where: { id: booking.id, slotId: booking.slotId },
      data: { slotId: null, cancelledAt: new Date() },
    });
    await auditOrder(req, booking.order, "pickup_appointment_cancelled");
  }
  res.json({ ok: true });
});

function pickupBookingPath(market: string, token: string) {
  return "/" + market.toLowerCase() + "/book-appointment#" + token;
}

export function pickupBookingUrl(path: string) {
  const base = process.env.STOREFRONT_URL ?? (process.env.NODE_ENV === "production" ? "" : "http://localhost:5173");
  if (!/^https?:\/\//i.test(base)) throw bad("Configure the storefront URL before sending pickup emails.");
  return new URL(path, base).href;
}

export async function issuePickupLink(req: Parameters<RequestHandler>[0], orderId: string) {
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM \`Order\` WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findFirst({ where: { id: orderId, ...orderScope(req) }, include: orderDetails });
    if (!order) throw bad("Order not found.", 404);
    if (!isOpenForPickup(order)) throw bad("Only open orders with physical items can book pickup.", 409);
    const allowed = scopeLocations(req);
    const existing = await tx.pickupAppointment.findUnique({ where: { orderId } });
    const assigned = order.locationId ?? existing?.locationId;
    const options = assigned ? null : await activeLocationsForMarket(tx, order.marketId, allowed);
    const locationId = assigned ?? (options && await resolvePickupLocation(tx, options)) ?? null;
    const location = locationId ? await tx.location.findUnique({ where: { id: locationId } }) : null;
    if ((locationId && (!location?.active || await marketOfLocation(tx, location) !== order.marketId))
      || (allowed && (!locationId || !allowed.includes(locationId)))) {
      throw bad("Assign an active pickup location for this order’s market before sending the invitation.", 409);
    }
    if (existing?.slotId && existing.locationId !== locationId) throw bad("Cancel the existing pickup appointment before booking at another location.", 409);

    const address = location ? pickupAddress(location) : "";
    const expiresAt = existing && existing.expiresAt > new Date() ? existing.expiresAt : new Date(Date.now() + 30 * 86_400_000);
    const previousToken = existing?.locationId && sign("pickup-booking:" + orderId + ":" + existing.locationId + ":" + expiresAt.getTime());
    const token = previousToken && hashToken(previousToken) === existing.tokenHash
      ? previousToken : sign("pickup-booking:" + orderId + ":" + expiresAt.getTime());
    const data = { tokenHash: hashToken(token), expiresAt };
    await tx.pickupAppointment.upsert({
      where: { orderId },
      create: { orderId, locationId, address, ...data },
      update: existing?.startsAt ? data : { ...data, locationId, address },
    });
    if (existing?.cancelledAt && existing.locationId !== locationId) {
      await tx.pickupAppointment.update({
        where: { orderId },
        data: { locationId, startsAt: null, endsAt: null, timeZone: null, cancelledAt: null, address },
      });
    }
    return { order, path: pickupBookingPath(order.market.code, token), expiresAt, address };
  }, pickupTransaction);
  await auditOrder(req, result.order, "pickup_link_generated");
  return { path: result.path, expiresAt: result.expiresAt, address: result.address };
}

export const createPickupLink: RequestHandler<{ id: string }> = async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const { absolute } = z.object({ absolute: z.boolean().optional() }).parse(req.body ?? {});
  const link = await issuePickupLink(req, req.params.id);
  res.json(absolute ? { ...link, url: pickupBookingUrl(link.path) } : link);
};

const invitation = z.object({
  token: z.string().regex(/^(?:[\w-]{32}|[\w-]{43})$/),
  market: z.string().trim().toUpperCase().max(12),
});
const contact = z.object({
  slotId: z.string().max(40),
  name: z.string().trim().min(1, "Enter your name").max(150),
  email: z.string().trim().max(190).pipe(z.union([z.literal(""), z.email()])),
  phone: z.string().trim().max(40),
}).refine(({ email, phone }) => !!(email || phone), { message: "Enter an email address or phone number.", path: ["email"] });
const bookingInput = z.intersection(invitation, contact);

async function readInvitation(db: Prisma.TransactionClient, input: z.infer<typeof invitation>) {
  const entry = await db.pickupAppointment.findUnique({ where: { tokenHash: hashToken(input.token) }, include: appointmentDetails });
  if (!entry || entry.expiresAt <= new Date() || entry.order.market.code !== input.market) throw unavailable();
  if (entry.order.status === "cancelled") throw bad("This order was cancelled. Contact the store for help.", 409);
  return entry;
}

async function invitationLocation(db: Prisma.TransactionClient, order: PickupOrder, pinned: string | null) {
  if (!isOpenForPickup(order) || (pinned && order.locationId && pinned !== order.locationId)) {
    throw bad("Pickup booking is unavailable for this order. Contact the store for help.", 409);
  }
  const id = pinned ?? order.locationId ?? await resolvePickupLocation(db, await activeLocationsForMarket(db, order.marketId));
  if (!id) return null;
  const location = await db.location.findUnique({ where: { id } });
  if (!location?.active || await marketOfLocation(db, location) !== order.marketId) {
    throw bad("Pickup booking is unavailable for this order. Contact the store for help.", 409);
  }
  return location;
}

function confirmed(entry: { slotId: string | null; startsAt: Date | null; endsAt: Date | null; timeZone: string | null; address: string }) {
  if (!entry.slotId || !entry.startsAt || !entry.endsAt || !entry.timeZone) return null;
  return { id: entry.slotId, startsAt: entry.startsAt, endsAt: entry.endsAt, timeZone: entry.timeZone, address: entry.address };
}

pickupStoreRouter.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

pickupStoreRouter.post("/lookup", async (req, res) => {
  const entry = await readInvitation(prisma, invitation.parse(req.body));
  const { order, locationId, slotId } = entry;
  const location = slotId ? null : await invitationLocation(prisma, order, locationId);
  const includeUnavailable = req.query.includeUnavailable === "1";
  const now = new Date();
  const slots = location ? await prisma.pickupSlot.findMany({
    where: includeUnavailable
      ? { locationId: location.id, closedAt: null, startsAt: { gte: new Date(+now - 26 * 3_600_000) } }
      : upcomingSlots([location.id]),
    orderBy: { startsAt: "asc" },
    select: slotCapacityFields,
  }) : [];
  const shipping = parseJson<{ phone?: string }>(order.shippingAddress, {});
  res.json({
    number: order.number, items: order.items, address: location ? pickupAddress(location) : entry.address,
    name: slotId ? entry.name : order.customer?.name || order.shippingName,
    email: slotId ? entry.email : order.customer?.email ?? "",
    phone: slotId ? entry.phone : order.customer?.phone || shipping?.phone || "",
    booked: confirmed(entry),
    slots: slots.filter((slot) => includeUnavailable ? isPickupSlotScheduled(slot) : hasPickupCapacity(slot)).map((slot) => ({
      id: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt, timeZone: slot.timeZone,
      ...(includeUnavailable && { status: slot.startsAt <= now ? "passed" : hasPickupCapacity(slot) ? "available" : "full" }),
    })),
  });
});

pickupStoreRouter.post("/book", async (req, res) => {
  const input = bookingInput.parse(req.body);
  const initial = await readInvitation(prisma, input);
  const { booked, customer } = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM \`Order\` WHERE id = ${initial.orderId} FOR UPDATE`;
    const entry = await readInvitation(tx, input);
    if (entry.slotId) return { booked: confirmed(entry), customer: null };
    const location = await invitationLocation(tx, entry.order, entry.locationId);
    if (!location) throw slotTaken();

    await tx.$queryRaw`SELECT id FROM PickupSlot WHERE id = ${input.slotId} FOR UPDATE`;
    const slot = await tx.pickupSlot.findFirst({ where: { ...upcomingSlots([location.id]), id: input.slotId }, select: slotCapacityFields });
    if (!slot || !hasPickupCapacity(slot)) throw slotTaken();

    const booking = await tx.pickupAppointment.update({
      where: { id: entry.id },
      data: {
        locationId: location.id, slotId: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt, timeZone: slot.timeZone,
        address: pickupAddress(location), name: input.name, email: input.email, phone: input.phone, cancelledAt: null,
      },
    });
    return { booked: confirmed(booking), customer: { name: booking.name, email: booking.email, phone: booking.phone } };
  }, pickupTransaction);
  if (booked && customer?.email) {
    try {
      const [order, template] = await Promise.all([loadNoticeOrder(initial.orderId), getOrderEmailTemplate(pickupConfirmationTemplate)]);
      if (order && template) {
        const date = new Intl.DateTimeFormat("en", { timeZone: booked.timeZone, dateStyle: "full" }).format(booked.startsAt);
        const time = new Intl.DateTimeFormat("en", { timeZone: booked.timeZone, hour: "numeric", minute: "2-digit", timeZoneName: "short" })
          .formatRange(booked.startsAt, booked.endsAt);
        await sendOrderEmail(order, template, true, { date, time, address: booked.address, contact: customer, bookingLink: pickupBookingUrl(pickupBookingPath(input.market, input.token)) });
      }
    } catch (error) {
      console.error("pickup confirmation email failed:", (error as Error).message);
    }
  }
  res.json({ booked });
});
