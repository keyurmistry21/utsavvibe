import { NextResponse, type NextRequest } from "next/server";

const backend = process.env.BACKEND_URL ?? "http://localhost:4000";

// Admin redirects are permanent. Visitor-specific market redirects must stay temporary.
type Market = { code: string; countries: string[] };

function previewCountry(req: NextRequest) {
  if (process.env.NODE_ENV !== "development") return null;
  const country = req.nextUrl.searchParams.get("previewCountry")?.toUpperCase();
  return country && /^[A-Z]{2}$/.test(country) ? country : null;
}

function marketForCountry(markets: Market[], country: string) {
  const match = country ? markets.find(m => m.countries.includes(country)) : undefined;
  return (match ?? markets.find(m => m.code === "UK") ?? markets[0])?.code.toLowerCase() ?? "uk";
}

async function visitorMarket(req: NextRequest, markets: Market[]) {
  // Loopback requests do not carry the browser's public VPN address.
  // Preview a country for one request without modifying the saved market.
  const preview = previewCountry(req);
  if (preview) return marketForCountry(markets, preview);
  const saved = req.cookies.get("uv_market")?.value.toUpperCase();
  const chosen = markets.find(m => m.code.toUpperCase() === saved);
  if (chosen) return chosen.code.toLowerCase();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip");
  try {
    const response = await fetch(backend + "/api/store/visitor-country", {
      cache: "no-store", signal: AbortSignal.timeout(1500),
      headers: ip ? { "x-forwarded-for": ip } : {},
    });
    if (response.ok) {
      const { country } = await response.json();
      return marketForCountry(markets, country);
    }
  } catch { /* Location unavailable. Keep the existing UK fallback. */ }
  return marketForCountry(markets, "");
}

const POLICY_KEYS: Record<string, string> = { "refund-policy": "refund", "privacy-policy": "privacy", "terms-of-service": "terms", "shipping-policy": "shipping", "contact-information": "contact", "legal-notice": "legal" };
let cache: { at: number; map: Map<string, string>; markets: Market[] } = { at: 0, map: new Map(), markets: [] };

async function tables() {
  if (Date.now() - cache.at < 60_000) return cache;
  try {
    const [r, m] = await Promise.all([
      fetch(`${backend}/api/store/redirects`, { cache: "no-store", signal: AbortSignal.timeout(1500) }).then((x) => (x.ok ? (x.json() as Promise<[string, string][]>) : [])),
      fetch(`${backend}/api/store/markets`, { cache: "no-store", signal: AbortSignal.timeout(1500) }).then((x) => (x.ok ? (x.json() as Promise<Market[]>) : [])),
    ]);
    cache = { at: Date.now(), map: new Map(r), markets: m };
  } catch {
    cache = { ...cache, at: Date.now() - 50_000 }; // API down: keep the old table and retry in ~10 s
  }
  return cache;
}

function shopifyTarget(path: string, market: string): string | null {
  let m: RegExpMatchArray | null;
  if ((m = path.match(/^\/collections\/[^/]+\/products\/([^/]+)$/))) return `/${market}/products/${m[1]}`;
  if ((m = path.match(/^\/products\/([^/]+)$/))) return `/${market}/products/${m[1]}`;
  if (path === "/collections" || path === "/collections/all") return `/${market}/collections`;
  if ((m = path.match(/^\/collections\/([^/]+)$/))) return `/${market}/collections/${m[1]}`;
  if ((m = path.match(/^\/pages\/([^/]+)$/))) return `/${market}/pages/${m[1]}`;
  if ((m = path.match(/^\/blogs\/[^/]+\/([^/]+)$/))) return `/${market}/blog/${m[1]}`;
  if (/^\/blogs\/[^/]+$/.test(path)) return `/${market}/blog`;
  if ((m = path.match(/^\/policies\/([^/]+)$/)) && POLICY_KEYS[m[1]]) return `/${market}/policies/${POLICY_KEYS[m[1]]}`;
  if (path === "/cart") return `/${market}/cart`;
  return null;
}

// Every API call carries `Authorization: Bearer <jwt>`. The token stays in an httpOnly cookie that page scripts can't read
// (so an XSS bug can't steal it); this proxy copies it into the header on the server side before forwarding to the API.
// Only staff calls (/api/admin, /api/auth) have a session: the storefront has no sign-in.
export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;

  if (!path.startsWith("/api")) {
    if (req.method !== "GET" && req.method !== "HEAD") return NextResponse.next();
    const [market, page="home"] = path.split("/").filter(Boolean).map(part=>decodeURIComponent(part).toLowerCase());
    if (/^[a-z]{2}$/.test(market) && page !== "access-denied") {
      const token = req.cookies.get("uv_cust")?.value ?? "";
      const response = await fetch(backend+"/api/store/access",{cache:"no-store",headers:{cookie:"uv_cust="+encodeURIComponent(token)}});
      if(!response.ok) return new NextResponse("Store temporarily unavailable",{status:503});
      const access = await response.json();
      if(access.blocked || access.denied.includes(page)){
        const login = access.mode==="login" && !access.member;
        return NextResponse.redirect(new URL("/"+market+(login?"/account":"/access-denied"),req.url));
      }
      return NextResponse.next();
    }
    const t = await tables();
    const key = (path.replace(/\/+$/, "") || "/").toLowerCase();
    const custom = t.map.get(key);
    if (!custom && key !== "/" && !shopifyTarget(key, "uk")) return NextResponse.next();
    // Let the browser opt into a public address lookup only on a local dev server.
    const local = ["localhost","127.0.0.1","[::1]"].includes(req.nextUrl.hostname);
    const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip");
    if (process.env.NODE_ENV === "development" && local && key === "/" && !custom && !previewCountry(req)
      && (!forwarded || ["127.0.0.1","::1","::ffff:127.0.0.1"].includes(forwarded))) {
      const headers = new Headers(req.headers);
      headers.set("x-uv-local-market","1");
      return NextResponse.next({request:{headers}});
    }
    const code = custom ? "" : await visitorMarket(req, t.markets);
    const target = custom ?? (key === "/" ? "/" + code : shopifyTarget(key, code));
    if (!target) return NextResponse.next();
    const url = /^https:\/\//i.test(target) ? new URL(target) : new URL(target, req.nextUrl.origin);
    if (url.origin === req.nextUrl.origin && url.pathname === path) return NextResponse.next(); // never loop
    if (url.origin === req.nextUrl.origin) url.search = req.nextUrl.search;
    if (custom) return NextResponse.redirect(url, 301);
    if (previewCountry(req)) url.searchParams.delete("previewCountry");
    const redirect = NextResponse.redirect(url, 307);
    redirect.headers.set("Cache-Control", "private, no-store");
    return redirect;
  }

  const cookie = path.startsWith("/api/admin") || path.startsWith("/api/auth") ? "uv_session" : null;
  const token = cookie ? req.cookies.get(cookie)?.value : null;
  if (!token || req.headers.has("authorization")) return NextResponse.next(); // no session, or the caller (e.g. an API key) brought its own
  const headers = new Headers(req.headers);
  headers.set("authorization", `Bearer ${token}`);
  return NextResponse.rewrite(new URL(path + req.nextUrl.search, backend), { request: { headers } });
}

// API calls, plus only the page paths that can be old Shopify URLs or admin-defined redirects (so normal pages skip the proxy).
export const config = { matcher: ["/uk/:path*", "/us/:path*", "/ca/:path*", "/api/:path*", "/((?!_next/|uploads/|admin(?:/|$)|favicon.ico|robots.txt|sitemap.xml|(?:uk|us|ca)(?:/|$)|p/|.*\\.[a-z0-9]+$).*)"] };
