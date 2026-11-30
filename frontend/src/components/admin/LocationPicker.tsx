"use client";

import { useAdminLocation } from "@/lib/adminLocation";
import { Select } from "../Select";

// "Working at": only the locations this person is assigned to. Hidden when there is one (it is simply used).
export function LocationPicker() {
  const { location, locations, setLocation, single } = useAdminLocation();
  if (single) return <div className="mktpick" title="Your location"><label>Working at</label><div className="readonly locked"><span>{locations[0].name}</span></div></div>;
  if (locations.length < 2) return null;
  return (
    <div className="mktpick">
      <label htmlFor="adm-loc">Working at</label>
      <Select id="adm-loc" value={location ?? ""} onChange={(e) => setLocation(e.target.value || null)}>
        <option value="">All my locations</option>
        {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </Select>
    </div>
  );
}
