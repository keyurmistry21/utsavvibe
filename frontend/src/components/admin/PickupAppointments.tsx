"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useCan } from "@/lib/perms";
import { api } from "@/lib/api";
import { downloadCSV } from "@/lib/csv";
import { today } from "@/lib/dates";
import { pickupTime, type PickupItem, type PickupSlot } from "@/lib/pickupAppointments";
import { Select } from "../Select";
import { useApi } from "./hooks";
import styles from "./PickupAppointments.module.css";

const path = "/pickup-appointments";
const intervals = [15, 20, 30, 45, 60];
const timeZones = ["UTC", ...Intl.supportedValuesOf("timeZone")];

type Availability = {
  id: string; locationId: string; date: string; opensAt: string; closesAt: string;
  timeZone: string; interval: number; capacity: number;
};
type Slot = PickupSlot & { locationId: string; availabilityId: string | null; booked: number; capacity: number };
type Booking = {
  orderInScope: boolean;
  id: string; locationId: string; name: string; email: string; phone: string; address: string; cancelledAt: string | null;
  startsAt: string; endsAt: string; timeZone: string;
  order: { id: string; number: number; status: string; items: PickupItem[] };
};
type SettingsData = {
  locations: { id: string; name: string; active: boolean }[];
  availability: Availability[];
  slots: Slot[];
  bookings: Booking[];
};

const emptyAppointmentFilters = { query: "", locationId: "", date: "", fromTime: "", toTime: "", status: "" };
type AppointmentFilters = typeof emptyAppointmentFilters;
const bookingStatuses = { booked: "Booked", cancelled: "Cancelled", order_cancelled: "Order cancelled" } as const;

function bookingStatus(booking: Booking): keyof typeof bookingStatuses {
  return booking.cancelledAt ? "cancelled" : booking.order.status === "cancelled" ? "order_cancelled" : "booked";
}

function localPickupMoment(value: string, timeZone: string) {
  const instant = new Date(value);
  return {
    date: instant.toLocaleDateString("sv-SE", { timeZone }),
    time: instant.toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  };
}

function matchesAppointment(booking: Booking, filters: AppointmentFilters, query: string) {
  if (filters.locationId && booking.locationId !== filters.locationId) return false;
  if (filters.status && bookingStatus(booking) !== filters.status) return false;
  if (filters.date || filters.fromTime || filters.toTime) {
    const { date, time } = localPickupMoment(booking.startsAt, booking.timeZone);
    if ((filters.date && date !== filters.date) || (filters.fromTime && time < filters.fromTime) ||
      (filters.toTime && time > filters.toTime)) return false;
  }
  if (!query) return true;
  const fields = [
    booking.name, booking.email, booking.phone, "#" + booking.order.number, ...booking.order.items.map(({ title }) => title),
  ];
  if (fields.some((field) => field.toLowerCase().includes(query))) return true;
  const digits = query.replace(/\D/g, "");
  return !!digits && /^[\d+().\s-]+$/.test(query) && booking.phone.replace(/\D/g, "").includes(digits);
}

function pickupDay(date: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

function intervalLabel(interval: number) {
  return interval === 60 ? "1 hour" : interval + " minutes";
}

function AvailabilityEditor({ initial, defaults, zone, date, busy, save, cancel }: {
  initial?: Availability; defaults?: Availability; zone: string; date: string; busy: boolean; cancel: () => void;
  save: (settings: Pick<Availability, "opensAt" | "closesAt" | "timeZone" | "interval" | "capacity">) => void;
}) {
  const [opensAt, setOpensAt] = useState(initial?.opensAt ?? "");
  const [closesAt, setClosesAt] = useState(initial?.closesAt ?? "");
  const [timeZone, setTimeZone] = useState(initial?.timeZone ?? defaults?.timeZone ?? zone);
  const [interval, setInterval] = useState(initial?.interval ?? defaults?.interval ?? 15);
  const [capacity, setCapacity] = useState(String(initial?.capacity ?? defaults?.capacity ?? 1));

  return <form onSubmit={(event) => {
    event.preventDefault();
    if (date) save({ opensAt, closesAt, timeZone, interval, capacity: Number(capacity) });
  }}>
    <div className={styles.fields}>
      <div className="field">
        <label htmlFor="pickup-opens">Opening time</label>
        <input id="pickup-opens" type="time" value={opensAt} onChange={(event) => setOpensAt(event.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor="pickup-closes">Closing time</label>
        <input id="pickup-closes" type="time" value={closesAt} onChange={(event) => setClosesAt(event.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor="pickup-zone">Time zone at the pickup location</label>
        <input id="pickup-zone" list="pickup-zones" placeholder="e.g. America/Toronto" value={timeZone}
          onChange={(event) => setTimeZone(event.target.value)} required maxLength={80} />
        <datalist id="pickup-zones">{timeZones.map((zone) => <option value={zone} key={zone} />)}</datalist>
      </div>
      <div className="field">
        <label htmlFor="pickup-interval">Slot length</label>
        <Select id="pickup-interval" value={String(interval)} onChange={(event) => setInterval(Number(event.target.value))}>
          {intervals.map((minutes) => <option value={minutes} key={minutes}>{intervalLabel(minutes)}</option>)}
        </Select>
      </div>
      <div className="field">
        <label htmlFor="pickup-capacity">Bookings per slot</label>
        <input id="pickup-capacity" type="number" min={1} step={1} required value={capacity} onChange={(event) => setCapacity(event.target.value)} />
      </div>
    </div>
    <div className={styles.capacity}>
      <button className="primary" disabled={busy || !date}>{initial ? "Save changes" : "Add pickup hours"}</button>
      {initial && <button type="button" disabled={busy} onClick={cancel}>Cancel edit</button>}
    </div>
  </form>;
}

function CapacityEditor({ slot, busy, save }: { slot: Slot; busy: boolean; save: (capacity: number) => void }) {
  const [capacity, setCapacity] = useState(String(slot.capacity));

  function submit(event: FormEvent) {
    event.preventDefault();
    save(Number(capacity));
  }

  return <form className={styles.capacity} onSubmit={submit}>
    <input aria-label={"Booking limit for " + pickupTime(slot)} type="number" required min={Math.max(slot.booked, 1)}
      value={capacity} onChange={(event) => setCapacity(event.target.value)} />
    <button disabled={busy || Number(capacity) === slot.capacity}>Save</button>
  </form>;
}

export function PickupAppointments() {
  const { can } = useCan();
  const add = can("appointments.create");
  const edit = can("appointments.edit");
  const { data, error, reload } = useApi<SettingsData>(path);
  const [locationId, setLocationId] = useState("");
  const [scheduleLocation, setScheduleLocation] = useState("all");
  const [appointmentFilters, setAppointmentFilters] = useState(emptyAppointmentFilters);
  const [date, setDate] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formVersion, setFormVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const activeLocations = data?.locations.filter((location) => location.active) ?? [];
  const scheduleFilter = data?.locations.some(({ id }) => id === scheduleLocation) ? scheduleLocation : "all";
  const schedules = data?.availability.filter(({ locationId }) => scheduleFilter === "all" || locationId === scheduleFilter) ?? [];
  const selectedLocation = activeLocations.find((location) => location.id === locationId)?.id ?? activeLocations[0]?.id ?? "";
  const locationDefaults = data?.availability.find((entry) => entry.locationId === selectedLocation);
  const editing = data?.availability.find((entry) => entry.id === editingId);
  const dayWindows = new Set(data?.availability.filter((entry) => entry.locationId === selectedLocation && entry.date === date).map((entry) => entry.id));
  const selectedSlots = date ? data?.slots.filter((slot) => slot.locationId === selectedLocation && (
    slot.availabilityId ? dayWindows.has(slot.availabilityId)
      : new Intl.DateTimeFormat("en-CA", { timeZone: slot.timeZone, dateStyle: "short" }).format(new Date(slot.startsAt)) === date
  )) ?? [] : [];
  const locationName = (id: string) => data?.locations.find((location) => location.id === id)?.name;
  const now = Date.now();
  const appointmentQuery = appointmentFilters.query.trim().toLowerCase();
  const invalidTimeRange = !!appointmentFilters.toTime && appointmentFilters.fromTime > appointmentFilters.toTime;
  const appointments = invalidTimeRange ? [] : data?.bookings.filter((booking) => matchesAppointment(booking, appointmentFilters, appointmentQuery)) ?? [];
  const hasAppointmentFilters = Object.values(appointmentFilters).some(Boolean);

  function filterAppointments(field: keyof AppointmentFilters, value: string) {
    setAppointmentFilters((current) => ({ ...current, [field]: value }));
  }

  async function mutate(action: () => Promise<unknown>) {
    setBusy(true);
    setFailure("");
    try {
      await action();
      reload();
    } catch (error) {
      setFailure((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function exportAppointments() {
    setFailure("");
    try {
      const snapshot = await api<SettingsData>(path + "/export");
      const filtered = snapshot.bookings.filter((booking) => matchesAppointment(booking, appointmentFilters, appointmentQuery));
      saveCSV(filtered);
    } catch (error) {
      setFailure((error as Error).message);
    }
  }

  function saveCSV(filtered: Booking[]) {
    const header = ["Order number", "Customer name", "Email", "Phone", "Products", "Pickup location", "Pickup address",
      "Pickup date", "Start time", "End date", "End time", "Time zone", "Status"];
    const rows = filtered.map((booking) => {
      const start = localPickupMoment(booking.startsAt, booking.timeZone);
      const end = localPickupMoment(booking.endsAt, booking.timeZone);
      return [booking.order.number, booking.name, booking.email, booking.phone,
        booking.order.items.map(({ quantity, title }) => quantity + " × " + title).join("; "),
        locationName(booking.locationId) ?? "", booking.address, start.date, start.time, end.date, end.time, booking.timeZone,
        bookingStatuses[bookingStatus(booking)]];
    });
    downloadCSV([header, ...rows], "pickup-appointments-" + today() + ".csv");
  }

  return <>
    <div className="pagehead">
      <h2>Book Appointment</h2>
      <div className="headtools">
        {can("appointments.export") && <button type="button" onClick={exportAppointments} disabled={!appointments.length}>Export CSV</button>}
      </div>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {failure && <p className="error" role="alert">{failure}</p>}
    {!data && !error && <p>Loading appointments…</p>}
    {data && <>
      <section className="card" id="pickup-availability">
        <h3>{editing ? "Edit pickup availability" : "Pickup availability"}</h3>
        <p className="muted">{add ? "Add one or more sets of pickup hours for a date. Each set can have its own slot length and booking limit." : "Choose a location and date to view pickup slots."}</p>
        {activeLocations.length ? <>
          <div className={styles.fields}>
            <div className="field">
              <label htmlFor="pickup-location">Pickup location</label>
              <Select id="pickup-location" disabled={busy} value={selectedLocation} onChange={(event) => setLocationId(event.target.value)}>
                {activeLocations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
              </Select>
            </div>
            <div className="field">
              <label htmlFor="pickup-date">Pickup date</label>
              <input id="pickup-date" type="date" disabled={busy} value={date} onChange={(event) => setDate(event.target.value)} />
            </div>
          </div>
          {(editing ? edit : add) && <AvailabilityEditor key={JSON.stringify(editing ? [editing.id, formVersion] : [selectedLocation, date, formVersion])}
            initial={editing} defaults={locationDefaults} zone={data.slots.find((slot) => slot.locationId === selectedLocation)?.timeZone ?? ""}
            date={date} busy={busy} cancel={() => setEditingId(null)} save={(settings) => void mutate(async () => {
              await api(path + "/availability", {
                method: "PUT", json: { ...settings, id: editing?.id, locationId: selectedLocation, date },
                toast: editing ? "Pickup hours updated" : "Pickup hours added",
              });
              setEditingId(null);
              setFormVersion((version) => version + 1);
            })} />}
        </> : <p>Add an active pickup location in <Link className="link" href="/admin/settings/locations">Locations</Link> to set pickup hours.</p>}
      </section>

      <section className="card" aria-labelledby="scheduled-pickup-heading">
        <div className={styles.scheduleHeader}>
          <h3 id="scheduled-pickup-heading">Scheduled pickup hours</h3>
          <Select id="scheduled-pickup-location" aria-label="Filter scheduled pickup hours by location"
            value={scheduleFilter} onChange={(event) => setScheduleLocation(event.target.value)}>
            <option value="all">All locations</option>
            {data.locations.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </Select>
        </div>
        {schedules.length ? <div className={styles.table}>
          <table>
            <thead><tr><th scope="col">Date and hours</th><th scope="col">Location</th><th scope="col">Slot length</th><th scope="col">Bookings per slot</th>{edit && <th scope="col">Actions</th>}</tr></thead>
            <tbody>{schedules.map((entry) => <tr key={entry.id}>
              <td>{pickupDay(entry.date)}<div className="muted">{entry.opensAt}–{entry.closesAt} · {entry.timeZone}</div></td>
              <td>{locationName(entry.locationId)}</td>
              <td>{intervalLabel(entry.interval)}</td>
              <td>{entry.capacity}</td>
              {edit && <td><div className={styles.capacity}>
                {activeLocations.some((location) => location.id === entry.locationId) && <a href="#pickup-availability" className="link"
                  onClick={() => { setLocationId(entry.locationId); setDate(entry.date); setEditingId(entry.id); }}>Edit</a>}
                <button type="button" disabled={busy} onClick={() => void mutate(() =>
                  api(path + "/availability/" + entry.id, { method: "DELETE", toast: "Pickup hours removed" }))}>Remove hours</button>
              </div></td>}
            </tr>)}</tbody>
          </table>
        </div> : <p className="muted">{scheduleFilter === "all" ? "No pickup dates scheduled." : "No pickup hours scheduled for this location."}</p>}
      </section>

      <section className="card">
        <h3>{date ? "Time slots for " + pickupDay(date) : "Time slots"}</h3>
        {selectedSlots.length ? <div className={styles.table}>
          <table>
            <thead><tr><th scope="col">Time</th><th scope="col">Booked</th><th scope="col">Booking limit</th><th scope="col">Status</th></tr></thead>
            <tbody>{selectedSlots.map((slot) => <tr key={slot.id}>
              <td>{pickupTime(slot)}</td>
              <td>{slot.booked} of {slot.capacity}</td>
              <td>{edit && +new Date(slot.startsAt) > now ? <CapacityEditor key={slot.id + ":" + slot.capacity} slot={slot} busy={busy}
                save={(capacity) => void mutate(() => api(path + "/slots/" + slot.id + "/capacity", {
                  method: "PATCH", json: { capacity }, toast: "Booking limit saved",
                }))} /> : slot.capacity}</td>
              <td>{+new Date(slot.startsAt) <= now ? "Started" : slot.booked >= slot.capacity ? "Full" : slot.availabilityId || +new Date(slot.endsAt) - +new Date(slot.startsAt) === 900_000
                ? "Available" : "Earlier slot"}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="muted">{date ? "No upcoming slots for this date." : "Select a pickup date to view its slots and adjust individual booking limits."}</p>}
      </section>

      <section className="card" aria-labelledby="pickup-appointments-heading">
        <h3 id="pickup-appointments-heading">Appointments</h3>
        <p className="muted">From Orders, choose Email and select Book a Pickup Appointment.</p>
        <div className={styles.appointmentFilters}>
          <div className={styles.fields}>
            <div className="field">
              <label htmlFor="appointment-search">Search appointments</label>
              <input id="appointment-search" type="search" placeholder="Customer, order or product"
                value={appointmentFilters.query} onChange={(event) => filterAppointments("query", event.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="appointment-location">Pickup location</label>
              <Select id="appointment-location" value={appointmentFilters.locationId} aria-label="Filter appointments by location"
                onChange={(event) => filterAppointments("locationId", event.target.value)}>
                <option value="">All locations</option>
                {data.locations.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </Select>
            </div>
            <div className="field">
              <label htmlFor="appointment-status">Status</label>
              <Select id="appointment-status" value={appointmentFilters.status} aria-label="Filter appointments by status"
                onChange={(event) => filterAppointments("status", event.target.value)}>
                <option value="">All statuses</option>
                {Object.entries(bookingStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </div>
            <div className="field">
              <label htmlFor="appointment-date">Pickup date</label>
              <input id="appointment-date" type="date" value={appointmentFilters.date}
                onChange={(event) => filterAppointments("date", event.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="appointment-from">Starts from</label>
              <input id="appointment-from" type="time" value={appointmentFilters.fromTime}
                onChange={(event) => filterAppointments("fromTime", event.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="appointment-to">Starts by</label>
              <input id="appointment-to" type="time" value={appointmentFilters.toTime}
                onChange={(event) => filterAppointments("toTime", event.target.value)} />
            </div>
          </div>
          <button type="button" disabled={!hasAppointmentFilters} onClick={() => setAppointmentFilters(emptyAppointmentFilters)}>Clear filters</button>
        </div>
        {invalidTimeRange ? <p className="error" role="alert">The end of the time range must be at or after its start.</p>
          : appointments.length ? <div className={styles.table}>
          <table>
            <thead><tr><th scope="col">Order</th><th scope="col">Customer</th><th scope="col">Products</th><th scope="col">Appointment</th><th scope="col">Status</th>{edit && <th scope="col">Action</th>}</tr></thead>
            <tbody>{appointments.map((booking) => <tr key={booking.id}>
              <td>{can("orders.view") && booking.orderInScope ? <Link className="link" href={"/admin/orders/" + booking.order.id}>#{booking.order.number}</Link> : "#" + booking.order.number}</td>
              <td><strong>{booking.name}</strong><div>{booking.email}</div><div>{booking.phone}</div></td>
              <td>{booking.order.items.map((item, index) => <div key={index}>{item.quantity} × {item.title}</div>)}</td>
              <td>{pickupTime(booking)}<div className="muted">{booking.address}</div></td>
              <td>{bookingStatuses[bookingStatus(booking)]}</td>
              {edit && <td>{!booking.cancelledAt && <button type="button" disabled={busy} onClick={() => {
                if (confirm("Cancel this appointment and release its place?")) {
                  void mutate(() => api(path + "/" + booking.id + "/cancel", { method: "POST", toast: "Appointment cancelled" }));
                }
              }}>Cancel appointment</button>}</td>}
            </tr>)}</tbody>
          </table>
        </div> : <p className="muted">{hasAppointmentFilters ? "No appointments match these filters." : "No pickup appointments yet."}</p>}
      </section>
    </>}
  </>;
}
