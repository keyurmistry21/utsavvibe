import { isIP } from "node:net";
import type { Request } from "express";
import geoip from "geoip-lite";

export function localCountry(ip:unknown) {
  return typeof ip === "string" && isIP(ip) ? geoip.lookup(ip)?.country ?? "" : "";
}

// Visitor location for the reports. Offline lookup (no third party sees the visitor); the IP is used once and never stored.
export function geoOf(req: Request) {
  const fwd = String(req.headers["x-forwarded-for"] ?? "").split(",")[0]?.trim();
  let ip = (fwd || req.ip || "").replace(/^::ffff:/, "");
  let g = ip ? geoip.lookup(ip) : null;
  // local testing only: visits from your own machine have no location, so pretend they came from GEO_DEV_IP
  if (!g && process.env.NODE_ENV !== "production" && process.env.GEO_DEV_IP) { ip = process.env.GEO_DEV_IP; g = geoip.lookup(ip); }
  return {
    country: g?.country ?? "",
    region: (g?.region ?? "").slice(0, 60),
    city: (g?.city ?? "").slice(0, 80),
    lat: g?.ll ? Math.round(g.ll[0] * 10) / 10 : null,
    lng: g?.ll ? Math.round(g.ll[1] * 10) / 10 : null,
  };
}

export function deviceOf(req: Request): "mobile" | "tablet" | "desktop" {
  const ua = String(req.headers["user-agent"] ?? "");
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)) return "tablet";
  if (/mobi|iphone|ipod|android|blackberry|phone/i.test(ua)) return "mobile";
  return "desktop";
}
