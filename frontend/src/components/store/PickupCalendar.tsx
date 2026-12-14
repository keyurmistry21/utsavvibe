"use client";

import { useState } from "react";
import styles from "./PickupBookingForm.module.css";

const monthLabel = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
const dayLabel = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeZone: "UTC" });
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function PickupCalendar({ days, day, onChoose }: { days: string[]; day: string; onChoose: (day: string) => void }) {
  const firstMonth = days[0].slice(0, 7);
  const lastMonth = days[days.length - 1].slice(0, 7);
  const [view, setView] = useState(day ? day.slice(0, 7) : firstMonth);
  const month = view < firstMonth ? firstMonth : view > lastMonth ? lastMonth : view;
  const first = new Date(month + "-01T00:00:00Z");
  const lead = (first.getUTCDay() + 6) % 7;
  const end = new Date(first);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const lastDay = end.getUTCDate();
  const weeks = Math.ceil((lead + lastDay) / 7);
  const available = new Set(days);

  function move(direction: number) {
    const next = new Date(first);
    next.setUTCMonth(next.getUTCMonth() + direction);
    setView(next.toISOString().slice(0, 7));
  }

  return <fieldset className={styles.calendar}>
    <legend>Pickup date</legend>
    <div className={styles.calendarHeader}>
      <button type="button" aria-label="Previous month" disabled={month <= firstMonth} onClick={() => move(-1)}>‹</button>
      <strong aria-live="polite">{monthLabel.format(first)}</strong>
      <button type="button" aria-label="Next month" disabled={month >= lastMonth} onClick={() => move(1)}>›</button>
    </div>
    <table className={styles.calendarDays} aria-label={monthLabel.format(first) + " pickup dates"}>
      <thead><tr>{weekdays.map((weekday) => <th key={weekday} scope="col">{weekday}</th>)}</tr></thead>
      <tbody>{Array.from({ length: weeks }, (_, week) => <tr key={week}>
        {weekdays.map((weekday, index) => {
          const number = week * 7 + index - lead + 1;
          if (number < 1 || number > lastDay) return <td key={weekday} />;
          const date = month + "-" + String(number).padStart(2, "0");
          return <td key={weekday}>
            <button type="button" disabled={!available.has(date)} aria-pressed={day === date}
              aria-label={dayLabel.format(new Date(date + "T00:00:00Z"))} onClick={() => onChoose(date)}>
              {number}
            </button>
          </td>;
        })}
      </tr>)}</tbody>
    </table>
  </fieldset>;
}
