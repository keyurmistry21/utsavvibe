"use client";

import { Select } from "../Select";

type Direction = "asc" | "desc";
export type ListSort<Key extends string> = { sort: Key; dir: Direction };

export function nextListSort<Key extends string>(value: ListSort<Key>, sort: Key): ListSort<Key> {
  return { sort, dir: value.sort === sort && value.dir === "asc" ? "desc" : "asc" };
}

const directionName = { asc: "ascending", desc: "descending" } as const;
const arrows = { asc: "↑", desc: "↓" } as const;

export function ListSortHeading<Key extends string>({ label, sort, value, onChange, className = "", hint }: {
  label: string;
  sort: Key;
  value: ListSort<Key>;
  onChange: (value: ListSort<Key>) => void;
  className?: string;
  hint?: string;
}) {
  const active = value.sort === sort;
  const next = nextListSort(value, sort);
  const action = `Sort by ${label} ${directionName[next.dir]}`;
  const current = active ? `. Currently ${directionName[value.dir]}` : "";
  const description = hint ? `. ${hint}` : "";
  return (
    <span className={className}>
      <button
        type="button"
        className="list-sort-heading"
        aria-label={action + current + description}
        title={action + current + description}
        onClick={() => onChange(next)}
      >
        <span className="list-sort-label">{label}</span>
        <span className="list-sort-arrow" aria-hidden="true">{active ? arrows[value.dir] : "↕"}</span>
      </button>
    </span>
  );
}

export function CompactListSort<Key extends string>({ options, value, onChange }: {
  options: readonly (readonly [Key, string])[];
  value: ListSort<Key>;
  onChange: (value: ListSort<Key>) => void;
}) {
  const next = nextListSort(value, value.sort);
  return (
    <div className="list-sort-compact" role="group" aria-label="List sorting">
      <span aria-hidden="true">Sort by</span>
      <Select aria-label="Sort by" value={value.sort} onChange={(e) => {
        const option = options.find(([key]) => key === e.target.value);
        if (option) onChange(nextListSort(value, option[0]));
      }}>
        {options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </Select>
      <button
        type="button"
        aria-label={`Currently ${directionName[value.dir]}. Switch to ${directionName[next.dir]}`}
        onClick={() => onChange(next)}
      >
        <span aria-hidden="true">{arrows[value.dir]}</span>
      </button>
    </div>
  );
}
