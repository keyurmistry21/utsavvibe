import type { SavedCart } from "@prisma/client";
import { Router, type Request } from "express";
import { z } from "zod";
import { prisma, parseJson } from "./db.js";
import { sign } from "./secrets.js";
import { scopeCodes, scopeLocations } from "./auth.js";
import { sendMail, storeName, mailSubject, mailConfigured } from "./mail.js";
import { layout, esc } from "./emails.js";
import { isEmailHtml, renderEmailHtml } from "./emailTemplateHtml.js";
import { getSetting, putSetting } from "./appSettings.js";

const hour = 3600000;
const expiry = () => new Date(Date.now() - 30 * 24 * hour);
const site = () => (process.env.STOREFRONT_URL || "").replace(/\/$/, "");
export const deviceKey = z.string().regex(/^[a-f0-9]{64}$/);
export const ownerKey = (market: string, key: string) => sign("saved-cart:" + market + ":" + key);
type Item = { variantId: string; title: string; quantity: number; unitPrice: number; image?: string; pricingLocation?: { id: string; name: string } };
const itemsOf = (cart: SavedCart) => parseJson<Item[]>(cart.items, []);
const stamp = (cart: SavedCart) => cart.id + "." + cart.updatedAt.getTime();
const token = (cart: SavedCart, action: string) => cart.id + "." + sign(action + ":" + stamp(cart));

export async function resolveCart(value: string, action: string) {
  const id = value.split(".")[0];
  if (!id || value.length > 150) return null;
  const cart = await prisma.savedCart.findUnique({ where: { id } });
  return cart && cart.updatedAt > expiry() && token(cart, action) === value ? cart : null;
}

export const savedStore = Router();
savedStore.get("/recover/saved-:value", async (req, res) => {
  const cart = await resolveCart(req.params.value, "recover");
  res.setHeader("Cache-Control", "no-store");
  if (!cart) return void res.status(404).json({ error: "Cart link expired" });
  res.json({ marketCode: cart.market, items: itemsOf(cart), email: "", name: "" });
});
savedStore.get("/saved-cart/stop/:value", async (req, res) => {
  const cart = await resolveCart(req.params.value, "stop");
  if (cart) {
    await prisma.savedCart.deleteMany({ where: { id: cart.id, updatedAt: cart.updatedAt } });
    if (cart.customerId) await prisma.customer.updateMany({ where: { id: cart.customerId }, data: { acceptsEmail: false } });
  }
  res.type("text").send("This saved cart is no longer scheduled for reminders.");
});

const settings = z.object({
  enabled: z.boolean(), hours: z.number().int().min(1).max(336),
  subject: z.string().trim().min(1).max(200), email: z.string().trim().min(1).max(12000),
  whatsapp: z.string().trim().min(1).max(3000),
});
type Config = z.infer<typeof settings>;

export function cartMessage(cart: SavedCart, config: Config) {
  const items = itemsOf(cart);
  const url = site() + "/" + cart.market.toLowerCase() + "/cart?recover=saved-" + token(cart, "recover");
  const stop = site() + "/api/store/saved-cart/stop/" + token(cart, "stop");
  const price = (item: Item) => cart.currency + " " + (item.unitPrice * item.quantity / 100).toFixed(2);
  const products = items.map(i => i.quantity + " x " + i.title + " (" + price(i) + ")").join("\n");
  const fields: Record<string, string> = {
    "customer.name": cart.name || "there", "customer.first_name": cart.name.trim().split(/\s+/)[0] || "there",
    "store.name": storeName(), "product.name": items.map(i => i.title).join(", "), "cart.link": url,
  };
  const merge = (s: string, html = false) => s.replace(/{{\s*([\w.]+)\s*}}/g, (match, key) =>
    Object.hasOwn(fields, key) ? (html ? esc(fields[key]) : fields[key]) : match);
  const subject = mailSubject(merge(config.subject));
  const formatted = isEmailHtml(config.email) ? renderEmailHtml(merge(config.email, true)) : null;
  const list = items.map(i => '<p>' + (i.image ? '<img width="60" alt="" src="' + esc(site() + i.image) + '"> ' : "") +
    esc(i.quantity + " x " + i.title + " - " + price(i)) + '</p>').join("");
  const html = layout({ heading: subject, preheader: subject, intro: formatted?.html ?? esc(merge(config.email)).replace(/\n/g, "<br>"),
    cta: { url, label: "Complete your purchase" }, body: list + '<p><a href="' + esc(stop) + '">Unsubscribe</a></p>' });
  const text = [formatted?.text ?? merge(config.email), products, url, "Unsubscribe: " + stop].join("\n\n");
  const whatsapp = merge(config.whatsapp);
  return { subject, html, text, whatsapp: whatsapp.includes(url) ? whatsapp : whatsapp + "\n\n" + url };
}

async function eligible(cart: SavedCart, channel: "email" | "whatsapp") {
  if (channel === "email" ? !cart.email || cart.emailAt : !cart.phone || cart.whatsappAt) return false;
  if (cart.customerId) {
    const c = await prisma.customer.findUnique({ where: { id: cart.customerId } });
    if (!c || (channel === "email" ? !c.acceptsEmail || c.email !== cart.email : !c.acceptsWhatsapp || c.phone !== cart.phone)) {
      await prisma.savedCart.updateMany({ where: { id: cart.id, updatedAt: cart.updatedAt }, data: channel === "email" ? { email: null } : { phone: null } });
      return false;
    }
  }
  const later = await prisma.order.findFirst({ where: {
    createdAt: { gte: cart.updatedAt }, status: { not: "draft" },
    OR: [...(cart.customerId ? [{ customerId: cart.customerId }] : []),
      ...(cart.email ? [{ customer: { email: cart.email } }] : []),
      ...(cart.phone ? [{ customer: { phone: cart.phone } }] : [])],
  }, select: { id: true } });
  if (later) await prisma.savedCart.deleteMany({ where: { id: cart.id, updatedAt: cart.updatedAt } });
  return !later;
}

export async function remind(cart: SavedCart, channel: "email" | "whatsapp", config: Config) {
  if (!site() || !await eligible(cart, channel)) return { status: "Skipped" };
  const message = cartMessage(cart, config);
  const claim = new Date();
  const field = channel === "email" ? "emailAt" : "whatsappAt";
  const where = { id: cart.id, updatedAt: cart.updatedAt };
  const result = await prisma.savedCart.updateMany({ where: { ...where, [field]: null }, data: { [field]: claim } });
  if (!result.count) return { status: "Already processed or changed" };
  if (channel === "whatsapp") return { status: "Prepared", message: message.whatsapp };
  const { subject, html, text } = message;
  const sent = await sendMail({ to: cart.email!, subject, html, text, kind: "saved_cart" });
  if (sent.status !== "sent") await prisma.savedCart.updateMany({ where: { ...where, emailAt: claim }, data: { emailAt: null } });
  return { status: sent.status };
}

export async function runSavedCarts() {
  await prisma.savedCart.deleteMany({ where: { updatedAt: { lt: expiry() } } });
  const config = await getSetting("savedCarts");
  if (!config.enabled || !mailConfigured() || !site()) return;
  const carts = await prisma.savedCart.findMany({ where: { emailAt: null, email: { not: null },
    updatedAt: { lte: new Date(Date.now() - config.hours * hour) } }, orderBy: { updatedAt: "asc" }, take: 100 });
  for (const cart of carts) await remind(cart, "email", config);
}

function scope(req: Request) {
  const markets = scopeCodes(req), locations = scopeLocations(req);
  return { market: markets ? { in: markets } : undefined, locationId: locations ? { in: locations } : undefined,
    updatedAt: { gt: expiry() } };
}

export const savedAdmin = Router();
savedAdmin.get("/", async (req, res) => {
  const config = await getSetting("savedCarts");
  const carts = await prisma.savedCart.findMany({ where: scope(req), orderBy: { updatedAt: "desc" }, take: 1000 });
  res.setHeader("Cache-Control", "no-store");
  res.json({ config, configured: !!site() && mailConfigured(), rows: carts.map(({ owner, customerId, ...row }) =>
    ({ ...row, items: parseJson<Item[]>(row.items, []), due: row.updatedAt.getTime() + config.hours * hour <= Date.now() })) });
});
savedAdmin.put("/", async (req, res) => {
  const config = settings.parse(req.body);
  if (config.enabled && (!site() || !mailConfigured())) return void res.status(400).json({ error: "Configure SMTP and STOREFRONT_URL first." });
  await putSetting("savedCarts", config);
  res.json(config);
});
savedAdmin.post("/send", async (req, res) => {
  const { ids, channel } = z.object({ ids: z.array(z.string().max(191)).min(1).max(50), channel: z.enum(["email", "whatsapp"]) }).parse(req.body);
  const config = await getSetting("savedCarts");
  const rows = await prisma.savedCart.findMany({ where: { ...scope(req), id: { in: ids } } });
  const results = [];
  for (const row of rows) results.push({ id: row.id, ...await remind(row, channel, config) });
  res.json(results);
});
