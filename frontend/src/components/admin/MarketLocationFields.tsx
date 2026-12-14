"use client";

import { useId } from "react";
import { Select } from "../Select";

type Option = { id: string; name: string };
type MarketOption = Option & { currency: string };

export function MarketLocationFields({
  markets, marketId, onMarketChange, marketHint,
  locations, locationId, onLocationChange, locationPlaceholder, locationError,
}: {
  markets: MarketOption[];
  marketId: string;
  onMarketChange?: (marketId: string) => void;
  marketHint?: string;
  locations: Option[];
  locationId: string;
  onLocationChange?: (locationId: string) => void;
  locationPlaceholder?: string;
  locationError?: string;
}) {
  const marketField = useId();
  const locationField = useId();

  return <>
    <div className="sidesec">
      <div className="sidehead"><label htmlFor={marketField}>Market</label></div>
      <Select id={marketField} value={marketId} disabled={!onMarketChange}
        onChange={(event) => onMarketChange?.(event.target.value)}>
        {markets.map(({ id, name, currency }) => <option key={id} value={id}>{name} ({currency})</option>)}
      </Select>
      {marketHint && <div className="muted">{marketHint}</div>}
    </div>
    <div className="sidesec">
      <div className="sidehead"><label htmlFor={locationField}>Store location</label></div>
      <Select id={locationField} value={locationId} disabled={!onLocationChange}
        onChange={(event) => onLocationChange?.(event.target.value)}>
        <option value="" disabled>{locationPlaceholder ?? "Select a store location"}</option>
        {locations.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </Select>
      {locationError && <div className="error" role="alert">{locationError}</div>}
    </div>
  </>;
}

