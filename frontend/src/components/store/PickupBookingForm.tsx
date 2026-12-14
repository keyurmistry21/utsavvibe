"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { pickupRequest, pickupTime, type ConfirmedPickup, type PickupItem, type PickupSlot } from "@/lib/pickupAppointments";
import { PickupCalendar } from "./PickupCalendar";
import styles from "./PickupBookingForm.module.css";

type BookingDetails = {
  number: number; items: PickupItem[]; address: string;
  name: string; email: string; phone: string;
  slots: PickupTimeOption[]; booked: ConfirmedPickup | null;
};

type PickupTimeOption = PickupSlot & { status?: "available" | "full" | "passed" };

function isAvailable(slot: PickupTimeOption) {
  return slot.status === undefined || slot.status === "available";
}

function slotDate(slot: PickupSlot) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: slot.timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(slot.startsAt));
}

function slotTime(slot: PickupSlot) {
  return new Intl.DateTimeFormat(undefined, { timeZone: slot.timeZone, hour: "numeric", minute: "2-digit", timeZoneName: "short" })
    .formatRange(new Date(slot.startsAt), new Date(slot.endsAt));
}

export function PickupBookingForm({ market }: { market: string }) {
  const [token, setToken] = useState<string | null>(null);
  const [details, setDetails] = useState<BookingDetails | null>(null);
  const [contact, setContact] = useState({ name: "", email: "", phone: "" });
  const [day, setDay] = useState("");
  const [slotId, setSlotId] = useState("");
  const [showContact, setShowContact] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    function readLink() {
      const hash = window.location.hash.slice(1);
      const state = window.history.state;
      const current = hash || state?.pickupBookingToken || "";
      if (hash) {
        const pickupBookingToken = /^(?:[\w-]{32}|[\w-]{43})$/.test(hash) ? hash : "";
        window.history.replaceState({ ...state, pickupBookingToken }, "", window.location.pathname + window.location.search);
      }
      setToken(current);
    }
    readLink();
    window.addEventListener("hashchange", readLink);
    return () => window.removeEventListener("hashchange", readLink);
  }, []);

  useEffect(() => {
    if (!token) return;
    let stale = false;
    setError("");
    setDetails(null);
    setDay("");
    setSlotId("");
    setShowContact(false);
    pickupRequest<BookingDetails>("lookup", { token, market }).then((data) => {
      if (stale) return;
      setDetails(data);
      setContact({ name: data.name, email: data.email, phone: data.phone });
    }).catch((error) => {
      if (!stale) setError(error.message);
    });
    return () => { stale = true; };
  }, [token, market]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!details || !slotId || saving) return;
    setError("");
    setSaving(true);
    try {
      const { booked } = await pickupRequest<{ booked: ConfirmedPickup }>("book", { token, market, slotId, ...contact });
      setDetails({ ...details, booked, slots: [] });
    } catch (error) {
      setError((error as Error).message);
      if ((error as { status?: number }).status === 409) {
        const latest = await pickupRequest<BookingDetails>("lookup", { token, market }).catch(() => null);
        if (latest) {
          setDetails(latest);
          setDay(latest.slots.some((slot) => isAvailable(slot) && slotDate(slot) === day) ? day : "");
          setSlotId("");
          setShowContact(false);
          if (latest.booked) setError("");
        }
      }
    } finally {
      setSaving(false);
    }
  }

  if (token === null) return <p role="status">Loading pickup booking…</p>;
  if (!token) return <div className={styles.panel}>
    <p>Open the personal booking link from UtsavVibe to choose a pickup time for your order.</p>
    <Link href={"/" + market + "/pages/contact"}>Contact us for a booking link</Link>
  </div>;
  if (!details) return error
    ? <p className={styles.feedback} role="alert">{error}</p>
    : <p role="status">Loading your pickup times…</p>;

  const days = [...new Set(details.slots.filter(isAvailable).map(slotDate))].sort();
  const selected = details.slots.find((slot) => slot.id === slotId && isAvailable(slot));
  const times = day ? details.slots.filter((slot) => slotDate(slot) === day) : [];

  return <div className={styles.layout}>
    <section className={styles.summary} aria-label="Order and pickup location">
      <h2>Order #{details.number}</h2>
      <ul>{details.items.map((item, index) => <li key={index}>{item.quantity} × {item.title}</li>)}</ul>
      {(details.booked?.address || details.address) && <>
        <h3>Pickup location</h3>
        <address>{details.booked?.address ?? details.address}</address>
      </>}
    </section>
    <section className={styles.panel}>
      {details.booked ? <div role="status">
        <h2>Pickup confirmed</h2>
        <p className={styles.confirmed}>{pickupTime(details.booked)}</p>
        <p>Bring your order number when you collect your items.</p>
      </div> : showContact && selected ? <>
        <h2>Confirm your contact details</h2>
        <p>{pickupTime(selected)}</p>
        <form className={styles.form} onSubmit={submit}>
          <label htmlFor="booking-name">Full name</label>
          <input id="booking-name" autoComplete="name" maxLength={150} value={contact.name}
            onChange={(e) => setContact({ ...contact, name: e.target.value })} required />
          <div className={styles.contacts}>
            <div>
              <label htmlFor="booking-email">Email</label>
              <input id="booking-email" type="email" autoComplete="email" maxLength={190} value={contact.email}
                onChange={(e) => setContact({ ...contact, email: e.target.value })} required={!contact.phone.trim()} />
            </div>
            <div>
              <label htmlFor="booking-phone">Phone</label>
              <input id="booking-phone" type="tel" autoComplete="tel" maxLength={40} value={contact.phone}
                onChange={(e) => setContact({ ...contact, phone: e.target.value })} required={!contact.email.trim()} />
            </div>
          </div>
          <p className="muted">Provide an email address or phone number.</p>
          <div className={styles.actions}>
            <button className="btn primary" disabled={saving}>{saving ? "Booking…" : "Confirm pickup"}</button>
            <button type="button" disabled={saving} onClick={() => { setShowContact(false); setError(""); }}>Change pickup time</button>
          </div>
        </form>
      </> : <>
        <h2>Choose your pickup date and time</h2>
        {!days.length ? <p>No pickup times are available right now. Check back using this link or contact the store.</p>
          : <form className={styles.form} onSubmit={(event) => {
            event.preventDefault();
            if (selected) { setShowContact(true); setError(""); }
          }}>
            <PickupCalendar days={days} day={day} onChoose={(date) => { if (date !== day) { setDay(date); setSlotId(""); } }} />
            {times.length > 0 && <fieldset className={styles.timeSlots}>
              <legend>Pickup time</legend>
              <div className={styles.timeGrid}>
                {times.map((slot) => <button key={slot.id} type="button" disabled={!isAvailable(slot)}
                  aria-pressed={slotId === slot.id} onClick={() => setSlotId(slot.id)}>
                  <span>{slotTime(slot)}</span>
                  {slot.status === "full" && <small>Full</small>}
                  {slot.status === "passed" && <small>Time passed</small>}
                </button>)}
              </div>
            </fieldset>}
            <button className="btn primary" disabled={!selected}>Next</button>
          </form>}
      </>}
      {error && <p className={styles.feedback} role="alert">{error}</p>}
    </section>
  </div>;
}
