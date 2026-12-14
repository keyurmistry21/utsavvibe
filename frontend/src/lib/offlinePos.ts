// Offline till: a downloaded catalogue to look items up without internet, and a queue of cash sales that sync when it returns.
// Everything lives in this browser (localStorage). The server re-prices and re-checks stock when a queued sale arrives, so an old price can't cheat the till.
import { api, type AdminUser } from "./api";

export type CatItem = { variantId: string; title: string; variant: string; options: Record<string, string>; sku: string | null; codes: string[]; locationCodes?: Record<string, { sku: string | null; barcode: string | null; stock: number }>; scannedLocationId?: string; continueSelling?: boolean; imageId: string | null; price: number; locationPrices?: Record<string, number>; stock: number; tracked: boolean; canSell: boolean };
export type Catalog = { savedAt: string; market: { id: string; code: string; currency: string; name: string; taxInclusive: boolean }; locations: { id: string; name: string; isDefault: boolean }[]; items: CatItem[] };
export type QueuedSale = { clientRef: string; queuedAt: string; summary: string; body: Record<string, unknown>; error?: string };

const CAT = "uv_pos_catalog", Q = "uv_pos_queue";
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };

export const newRef = () => `off${Date.now().toString(36)}${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, "0")).join("")}`.slice(0, 40);
/** A failed fetch (no connection) is a TypeError; a server answer, even an error, is not. */
export const isOffline = (e: unknown) => e instanceof TypeError || (typeof navigator !== "undefined" && !navigator.onLine);

type SavedCatalog = { accessKey: string; catalog: Catalog };
const catalogAccessKey = (user: AdminUser) => JSON.stringify([user.id, user.allowedMarkets, user.allowedLocations]);

export function getCatalog(user: AdminUser | null) {
  if (!user) return null;
  const saved = read<SavedCatalog | null>(CAT, null);
  return saved?.accessKey === catalogAccessKey(user) ? saved.catalog : null;
}

export async function downloadCatalog(user: AdminUser, signal: AbortSignal): Promise<Catalog> {
  const catalog = await api<Catalog>("/pos/catalog", { cache: "no-store", signal });
  if (!signal.aborted) write(CAT, { accessKey: catalogAccessKey(user), catalog });
  return catalog;
}

export function findInCatalog(raw: string, cat: Catalog): CatItem | null {
  const m = raw.match(/\/p\/([^/?#]+)/);
  const code = (m ? decodeURIComponent(m[1]) : raw).trim().toLowerCase();
  for (const item of cat.items) {
    for (const [scannedLocationId, location] of Object.entries(item.locationCodes ?? {})) {
      if (location.sku?.toLowerCase() === code || location.barcode?.toLowerCase() === code) {
        return {
          ...item,
          scannedLocationId,
          sku: location.sku ?? item.sku,
          stock: location.stock,
          canSell: location.stock > 0 || !!item.continueSelling || !item.tracked,
        };
      }
    }
    if (item.codes.some((candidate) => candidate.toLowerCase() === code)) return item;
  }
  return null;
}

export const getQueue = () => read<QueuedSale[]>(Q, []);
export const queueSale = (s: QueuedSale) => write(Q, [...getQueue(), s]);
export const dropQueued = (ref: string) => write(Q, getQueue().filter((s) => s.clientRef !== ref));

/** Send queued sales one by one. A sale the server refuses (stock gone, bad data) stays in the list with the reason, for staff to settle. */
export async function flushQueue(): Promise<{ sent: number; failed: number; offline: boolean }> {
  let sent = 0, failed = 0;
  for (const s of getQueue()) {
    try {
      await api("/pos/sale", { method: "POST", json: s.body });
      dropQueued(s.clientRef); sent++;
    } catch (e) {
      if (isOffline(e)) return { sent, failed, offline: true };
      failed++;
      write(Q, getQueue().map((x) => (x.clientRef === s.clientRef ? { ...x, error: (e as Error).message } : x)));
    }
  }
  return { sent, failed, offline: false };
}
