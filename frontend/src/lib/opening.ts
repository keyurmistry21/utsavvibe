export const defaultOpeningTitle = "We are opening in";
export type Opening = { local: string; zone: string };
export type PopupSchedule = { showMessage?: boolean; openingTitle?: string; opensAt?: string; byMarket?: boolean; openings?: Record<string, Opening> };

export const defaultZones: Record<string, string> = {
  UK: "Europe/London", GB: "Europe/London", US: "America/New_York",
  CA: "America/Toronto", IN: "Asia/Kolkata", AU: "Australia/Sydney",
};

// Sample both sides of a daylight saving transition. Skip nonexistent times
// and use the earlier instant when a local time occurs twice.
export function openingInstant(entry?: Opening) {
  if (!entry?.local) return;
  const local = Date.parse(entry.local + ":00Z");
  if (!Number.isFinite(local)) return;
  try {
    const fmt = new Intl.DateTimeFormat("sv-SE", {
      timeZone: entry.zone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    const wall = (ms: number) => fmt.format(ms).replace(" ", "T");
    for (const sample of [local - 86400000, local + 86400000]) {
      const offset = Date.parse(wall(sample) + ":00Z") - sample;
      const instant = local - offset;
      if (wall(instant) === entry.local) return new Date(instant).toISOString();
    }
  } catch { return; }
}

export function popupTime(settings: PopupSchedule, code: string) {
  return settings.byMarket ? openingInstant(settings.openings?.[code.toUpperCase()]) : settings.opensAt;
}

export function popupContent(settings: (PopupSchedule & { enabled: boolean; title: string; text: string }) | undefined, code: string) {
  if (!settings?.enabled) return null;
  const opensAt = popupTime(settings, code);
  const title = (opensAt ? settings.openingTitle ?? defaultOpeningTitle : settings.title).trim();
  const text = settings.showMessage === false ? "" : settings.text.trim();
  return opensAt || title || text ? { opensAt, title, text, regularTitle: settings.title.trim() } : null;
}
