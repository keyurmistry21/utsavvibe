import { useId } from "react";
import type { StoreVariant } from "@/lib/store";

export function LocationPriceOptions({ locations, selectedId, onChange }: {
  locations: NonNullable<StoreVariant["inStorePrices"]>;
  selectedId: string;
  onChange: (locationId: string) => void;
}) {
  const name = useId();
  return (
    <fieldset className="pdx-location-options">
      <legend>Location</legend>
      <div className="pdx-opts">
        {locations.map((location) => (
          <label key={location.locationId} className={`pdx-chip${selectedId === location.locationId ? " on" : ""}`}>
            <input type="radio" name={name} value={location.locationId} checked={selectedId === location.locationId}
              onChange={(event) => onChange(event.currentTarget.value)} />
            <span>{location.name}</span>
            <small style={{ color: location.soldOut ? "#963b26" : "#28623b" }}>
              {location.soldOut ? "Sold out" : "In stock"}
            </small>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
