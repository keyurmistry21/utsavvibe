export type PickupSlot = { id: string; startsAt: string; endsAt: string; timeZone: string };
export type PickupItem = { title: string; quantity: number };
export type ConfirmedPickup = PickupSlot & { address: string };

export function pickupTime(slot: Omit<PickupSlot, "id">) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: slot.timeZone, weekday: "short", day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "short",
  }).formatRange(new Date(slot.startsAt), new Date(slot.endsAt));
}

export async function pickupRequest<T>(action: "lookup" | "book", body: object) {
  const url = "/api/store/pickup-appointments/" + (action === "lookup" ? "lookup?includeUnavailable=1" : "book");
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.error === "validation" ? data.issues?.[0]?.message : data.error;
    throw Object.assign(new Error(message || "Pickup booking is temporarily unavailable."), { status: response.status });
  }
  return data as T;
}
