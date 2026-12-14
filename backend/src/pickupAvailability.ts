import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "./db.js";

export const pickupError = (message: string, status = 400) => Object.assign(new Error(message), { status });
export const pickupTransaction = { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted };
export const slotFields = { id: true, startsAt: true, endsAt: true, timeZone: true } as const;
export const slotCapacityFields = {
  ...slotFields, locationId: true, availabilityId: true, capacity: true,
  _count: { select: { appointments: true } },
} as const;

type SlotCapacity = Prisma.PickupSlotGetPayload<{ select: typeof slotCapacityFields }>;
const minute = 60_000;
const day = 86_400_000;
const intervals = [15, 20, 30, 45, 60];
const localDate = /^\d{4}-\d{2}-\d{2}$/;
const localTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export const capacityInput = z.number().int().min(1).max(2_147_483_647);
export const availabilityInput = z.object({
  locationId: z.string().max(40),
  date: z.string().regex(localDate, "Choose a pickup date"),
  opensAt: z.string().regex(localTime, "Choose an opening time"),
  closesAt: z.string().regex(localTime, "Choose a closing time"),
  timeZone: z.string().max(80).refine((zone) => zone === "UTC" || /^[a-z_]+\/[a-z0-9_+/-]+$/i.test(zone), "Choose a time zone"),
  interval: z.number().refine((value) => intervals.includes(value), "Choose a slot duration"),
  capacity: capacityInput,
});

type AvailabilityInput = z.infer<typeof availabilityInput>;

export const upcomingSlots = (locationIds: string[]): Prisma.PickupSlotWhereInput => ({
  locationId: { in: locationIds }, closedAt: null, startsAt: { gt: new Date() },
});

export function isPickupSlotScheduled(slot: SlotCapacity) {
  // Existing 15-minute slots are usable until staff replace them with a saved date.
  return !!slot.availabilityId || +slot.endsAt - +slot.startsAt === 15 * minute;
}

export function hasPickupCapacity(slot: SlotCapacity) {
  return isPickupSlotScheduled(slot) && slot._count.appointments < slot.capacity;
}

export async function resolvePickupLocation(
  db: Prisma.TransactionClient, options: { id: string }[],
) {
  if (options.length <= 1) return options[0]?.id;
  const slots = await db.pickupSlot.findMany({ where: upcomingSlots(options.map(({ id }) => id)), select: slotCapacityFields });
  const locations = [...new Set(slots.filter(hasPickupCapacity).map(({ locationId }) => locationId))];
  return locations.length === 1 ? locations[0] : undefined;
}

// Resolve a local wall time to UTC. Repeated or skipped times are ambiguous on DST transition dates.
function localInstant(value: string, timeZone: string) {
  const wallTime = new Date(value + ":00Z");
  if (!Number.isFinite(+wallTime) || wallTime.toISOString().slice(0, 16) !== value) throw pickupError("Enter a valid pickup date and time.");
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" });
  } catch {
    throw pickupError("Choose a valid time zone.");
  }
  function offsetAt(date: Date) {
    const zone = formatter.formatToParts(date).find((part) => part.type === "timeZoneName")?.value ?? "GMT";
    const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(zone);
    return match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) * minute : 0;
  }
  const offsets = new Set([-day, 0, day].map((delta) => offsetAt(new Date(+wallTime + delta))));
  const matches = [...offsets].map((offset) => new Date(+wallTime - offset))
    .filter((instant) => +instant + offsetAt(instant) === +wallTime);
  if (matches.length !== 1) throw pickupError("That local time is skipped or repeated when the clocks change. Choose another time.");
  return matches[0];
}

async function lockSlots(tx: Prisma.TransactionClient, where: Prisma.PickupSlotWhereInput) {
  const rows = await tx.pickupSlot.findMany({ where, select: { id: true } });
  const ids = rows.map(({ id }) => id);
  if (!ids.length) return [];
  await tx.$queryRaw`SELECT id FROM PickupSlot WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
  return tx.pickupSlot.findMany({ where: { id: { in: ids }, closedAt: null }, select: slotCapacityFields });
}

export async function savePickupAvailability(input: AvailabilityInput, current: { id: string; locationId: string } | null) {
  const { locationId, date, timeZone, opensAt, closesAt, interval, capacity } = input;
  if (opensAt >= closesAt) throw pickupError("Closing time must follow opening time on the pickup date.");
  const start = +localInstant(date + "T" + opensAt, timeZone);
  const end = +localInstant(date + "T" + closesAt, timeZone);
  const length = interval * minute;
  const windows = Array.from({ length: Math.floor((end - start) / length) }, (_, index) => ({
    startsAt: new Date(start + length * index), endsAt: new Date(start + length * (index + 1)),
  }));
  if (!windows.length) throw pickupError("Pickup hours must fit at least one slot.");

  return prisma.$transaction(async (tx) => {
    const locationIds = [...new Set(current ? [current.locationId, locationId] : [locationId])];
    await tx.$queryRaw`SELECT id FROM Location WHERE id IN (${Prisma.join(locationIds)}) ORDER BY id FOR UPDATE`;
    const location = await tx.location.findUnique({ where: { id: locationId }, select: { active: true } });
    if (!location?.active) throw pickupError("Choose an active pickup location.", 404);
    const now = new Date();
    const future = windows.filter(({ startsAt }) => startsAt > now);
    if (!future.length) throw pickupError("Choose hours with at least one future pickup time.");
    const old = current ? await tx.pickupAvailability.findFirst({ where: current }) : null;
    if (current && !old) throw pickupError("These pickup hours have changed. Reload the page and try again.", 409);
    const moving = !!old && (old.locationId !== locationId || old.date !== date);
    const sameDay = await tx.pickupAvailability.findMany({
      where: { locationId, date, ...(old && { id: { not: old.id } }) },
      select: { opensAt: true, closesAt: true, timeZone: true },
    });
    if (sameDay.some((entry) => +localInstant(date + "T" + entry.opensAt, entry.timeZone) < end &&
      +localInstant(date + "T" + entry.closesAt, entry.timeZone) > start)) {
      throw pickupError("These hours overlap another pickup window. Choose a different time or edit the existing hours.", 409);
    }
    const existing = await lockSlots(tx, {
      closedAt: null,
      OR: [
        ...(old ? [{ availabilityId: old.id, ...(moving ? { endsAt: { gt: now } } : { startsAt: { gt: now } }) }] : []),
        { locationId, startsAt: { lt: future[future.length - 1].endsAt }, endsAt: { gt: future[0].startsAt } },
      ],
    });

    const retained = new Map<number, SlotCapacity>();
    const close: string[] = [];
    for (const slot of existing) {
      if (moving && slot.availabilityId === old?.id) {
        if (slot._count.appointments) throw pickupError("This schedule has upcoming bookings. Cancel or reschedule those appointments before moving it.", 409);
        close.push(slot.id);
        continue;
      }
      if (slot.availabilityId && slot.availabilityId !== old?.id) {
        throw pickupError("These hours overlap another pickup window at this location.", 409);
      }
      const match = future.find((window) => +window.startsAt === +slot.startsAt && +window.endsAt === +slot.endsAt);
      const targetCapacity = old?.capacity === capacity && slot.availabilityId === old.id ? slot.capacity : capacity;
      if (slot._count.appointments > 0 && (!match || slot._count.appointments > targetCapacity)) {
        throw pickupError("These changes would affect an existing pickup appointment. Review the bookings for this date.", 409);
      }
      if (match) retained.set(+match.startsAt, slot);
      else close.push(slot.id);
    }

    const availability = old ? await tx.pickupAvailability.update({
      where: { id: old.id }, data: input,
    }) : await tx.pickupAvailability.create({ data: input });
    if (close.length) await tx.pickupSlot.updateMany({ where: { id: { in: close } }, data: { closedAt: now } });
    if (moving) await tx.pickupSlot.updateMany({ where: { availabilityId: availability.id }, data: { availabilityId: null } });
    const create: Prisma.PickupSlotCreateManyInput[] = [];
    for (const window of future) {
      const slot = retained.get(+window.startsAt);
      if (!slot) {
        create.push({ ...window, locationId, timeZone, capacity, availabilityId: availability.id });
      } else {
        const nextCapacity = old?.capacity === capacity && slot.availabilityId === old.id ? slot.capacity : capacity;
        if (slot.availabilityId !== availability.id || slot.timeZone !== timeZone || slot.capacity !== nextCapacity) {
          await tx.pickupSlot.update({ where: { id: slot.id }, data: { timeZone, capacity: nextCapacity, availabilityId: availability.id } });
        }
      }
    }
    if (create.length) await tx.pickupSlot.createMany({ data: create });
    return availability;
  }, pickupTransaction);
}

export async function removePickupAvailability(id: string, locationId: string) {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM Location WHERE id = ${locationId} FOR UPDATE`;
    const availability = await tx.pickupAvailability.findFirst({ where: { id, locationId }, select: { id: true } });
    if (!availability) throw pickupError("These pickup hours have changed. Reload the page and try again.", 409);
    const now = new Date();
    const slots = await lockSlots(tx, { availabilityId: id, closedAt: null, startsAt: { gt: now } });
    if (slots.some((slot) => slot._count.appointments > 0)) {
      throw pickupError("Cancel the remaining appointments before removing these pickup hours.", 409);
    }
    await tx.pickupSlot.updateMany({ where: { id: { in: slots.map((slot) => slot.id) } }, data: { closedAt: now } });
    await tx.pickupAvailability.delete({ where: { id } });
  }, pickupTransaction);
}

export async function updatePickupSlotCapacity(id: string, capacity: number) {
  return prisma.$transaction(async (tx) => {
    const [slot] = await lockSlots(tx, { id, closedAt: null, startsAt: { gt: new Date() } });
    if (!slot || slot.startsAt <= new Date()) throw pickupError("Pickup slot is no longer available.", 404);
    if (slot._count.appointments > capacity) throw pickupError("Capacity cannot be lower than the number of existing bookings.", 409);
    return tx.pickupSlot.update({ where: { id }, data: { capacity } });
  }, pickupTransaction);
}
