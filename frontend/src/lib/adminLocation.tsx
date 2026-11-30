"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, type AdminUser } from "./api";

type Loc = { id: string; name: string };
type Ctx = { location: string | null; locations: Loc[]; setLocation: (id: string | null) => void; single: boolean };
const C = createContext<Ctx>({ location: null, locations: [], setLocation: () => {}, single: false });
export const useAdminLocation = () => useContext(C);

/**
 * The location this person is working at right now. They can only pick from the locations an admin assigned
 * (everything for an owner). One location = chosen for them and no selector. null = all of theirs.
 */
export function AdminLocationProvider({ user, children }: { user: AdminUser; children: React.ReactNode }) {
  const [locations, setLocations] = useState<Loc[]>([]);
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => {
    api<Loc[]>("/orders/locations").then(setLocations).catch(() => setLocations([]));
    try { setPick(localStorage.getItem(`uv_loc:${user.id}`) || null); } catch { /* none */ }
  }, [user.id]);
  const single = locations.length === 1;
  const effective = single ? locations[0].id : pick && locations.some((l) => l.id === pick) ? pick : null;
  const setLocation = useCallback((id: string | null) => {
    setPick(id);
    try { id ? localStorage.setItem(`uv_loc:${user.id}`, id) : localStorage.removeItem(`uv_loc:${user.id}`); } catch { /* ignore */ }
  }, [user.id]);
  return <C.Provider value={{ location: effective, locations, setLocation, single }}>{children}</C.Provider>;
}
