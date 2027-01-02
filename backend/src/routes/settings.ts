import { restockLimit } from "../../../shared/restock.js";
import { restockEmail, restockValues } from "../restockNotifications.js";
import { announcementFields, restockFields, invalidWhatsAppPlaceholder, renderWhatsAppTemplate } from "../../../shared/whatsappTemplates.js";
import { announcementInput, restockWhatsAppInput } from "../orderWhatsAppTemplates.js";
import { activeLocationsForMarket } from "../stock.js";
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma, parseJson } from "../db.js";
import { pipeline } from "node:stream/promises";
import { requestFilters, restockQuery, restockCsv } from "../restock.js";
import { currentUser, requirePerm, scopeCodes, scopeLocations } from "../auth.js";
import { confirmationBlockFields, getOrderEmailTemplate, invalidTemplateField, isBuiltInTemplate, listOrderEmailTemplates, renderTemplatePreview, templateFields } from "../orderEmailTemplates.js";
import { testEmail } from "../emails.js";
import { shipFromAddress } from "./locations.js";
import { mailConfigured, sendMail } from "../mail.js";
import { getSetting, putSetting } from "../appSettings.js";
import { audit } from "../audit.js";
import { createOrderWhatsAppTemplate, isBuiltInWhatsAppTemplate, listOrderWhatsAppTemplates, removeOrderWhatsAppTemplate, updateOrderWhatsAppTemplate, whatsAppTemplateId, whatsAppTemplateInput } from "../orderWhatsAppTemplates.js";
import { loadStorefrontAppearance, saveStorefrontAppearance } from "../storefrontAppearance.js";

export const settingsRouter = Router();

settingsRouter.get("/storefront-appearance", async (_req, res) => res.json(await loadStorefrontAppearance()));
settingsRouter.put("/storefront-appearance", async (req, res) => res.json(await saveStorefrontAppearance(req.body)));

const shipFrom = z.object({
  name: z.string().default(""),
  company: z.string().default(""),
  line1: z.string().default(""),
  line2: z.string().default(""),
  city: z.string().default(""),
  region: z.string().default(""),
  postcode: z.string().default(""),
  country: z.string().default(""),
  phone: z.string().default(""),
});

// Sender address on labels = the default location (kept as an endpoint so labels and the General page keep working).
settingsRouter.get("/ship-from", async (_req, res) => {
  res.json(shipFrom.parse(await shipFromAddress()));
});

// Editing it edits the default location (created if there is none yet).
settingsRouter.put("/ship-from", async (req, res) => {
  const v = shipFrom.parse(req.body);
  const loc = await prisma.location.findFirst({ where: { isDefault: true } });
  const data = { name: v.name || v.company || "Main location", company: v.company, line1: v.line1, line2: v.line2, city: v.city, region: v.region, postcode: v.postcode, country: v.country.toUpperCase().slice(0, 2), phone: v.phone };
  if (loc) await prisma.location.update({ where: { id: loc.id }, data });
  else await prisma.location.create({ data: { ...data, isDefault: true } });
  res.json(v);
});

settingsRouter.get("/email-status", (_req, res) => {
  res.json({ configured: mailConfigured(), from: process.env.MAIL_FROM ?? null, host: process.env.SMTP_HOST ?? null, dev: /^(localhost|127\.0\.0\.1)$/.test(process.env.SMTP_HOST ?? ""), inboxUrl: process.env.MAILPIT_URL || "http://localhost:8026" });
});

// Only to the signed-in admin's own address, so this can't be used to send mail to strangers.
settingsRouter.post("/email-test", async (req, res) => {
  const user = (await currentUser(req))!;
  const r = await sendMail({ to: user.email, kind: "test", ...testEmail() });
  if (r.status !== "sent") return void res.status(502).json({ error: r.error ?? "Could not send" });
  res.json({ sent: true, to: user.email });
});

const emailTemplateInput = (restock = false, announcement = false) => z.object({
  name: z.string().trim().min(1).max(100),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(12000),
}).superRefine((value, ctx) => {
  for (const field of ["subject", "body"] as const) {
    const key = announcement ? invalidWhatsAppPlaceholder(value[field], announcementFields) : restock ? invalidWhatsAppPlaceholder(value[field], restockFields) : invalidTemplateField(value[field]);
    if (key) ctx.addIssue({ code: "custom", path: [field], message: `Unknown placeholder {{${key}}}` });
  }
});

settingsRouter.get("/notification-templates", async (req, res) => {
  requirePerm(req, "settings.manage");
  res.json({ templates: await listOrderEmailTemplates(), fields: templateFields, confirmationFields: confirmationBlockFields });
});

settingsRouter.get("/notification-templates/:id/preview", async (req, res) => {
  requirePerm(req, "settings.manage");
  const template = await getOrderEmailTemplate(req.params.id);
  if (!template) return void res.status(404).json({ error: "Template not found" });
  res.setHeader("Cache-Control", "no-store");
  if (template.id === "announcement") {
    const { announcementEmail } = await import("../announcement.js");
    return void res.json({ to: "avery@example.test", ...announcementEmail(template, { name: "Avery Patel", number: "#1001" }), attachment: null });
  }
  if (template.id === "restock") {
    const to = "avery@example.test";
    const values = restockValues({ email: to, phone: "+14165550142", productName: "Silk scarf - Blue", market: "CA", locationName: "Toronto" }, "Avery Patel");
    return void res.json({ to, ...restockEmail(template, values), attachment: null });
  }
  res.json(renderTemplatePreview(template));
});

settingsRouter.post("/notification-templates", async (req, res) => {
  const data = emailTemplateInput().parse(req.body);
  const template = await prisma.orderEmailTemplate.create({ data });
  await audit(req, "order_email_template_created", template.name);
  res.status(201).json(template);
});

settingsRouter.put("/notification-templates/:id", async (req, res) => {
  const id = req.params.id;
  const data = emailTemplateInput(id === "restock", id === "announcement").parse(req.body);
  if (isBuiltInTemplate(id)) {
    await prisma.orderEmailTemplate.upsert({ where: { id }, update: data, create: { id, ...data } });
  } else if (!(await prisma.orderEmailTemplate.updateMany({ where: { id }, data })).count) {
    return void res.status(404).json({ error: "Template not found" });
  }
  await audit(req, "order_email_template_updated", data.name);
  res.json({ id, ...data });
});

settingsRouter.delete("/notification-templates/:id", async (req, res) => {
  const id = req.params.id;
  if (!(await prisma.orderEmailTemplate.deleteMany({ where: { id } })).count) {
    return void res.status(404).json({ error: "Template not found" });
  }
  await audit(req, "order_email_template_removed", id);
  res.json({ ok: true });
});

settingsRouter.get("/whatsapp-notification-templates", async (req, res) => {
  requirePerm(req, "settings.manage");
  res.setHeader("Cache-Control", "no-store");
  res.json(await listOrderWhatsAppTemplates());
});

settingsRouter.post("/whatsapp-notification-templates", async (req, res) => {
  const data = whatsAppTemplateInput.parse(req.body);
  const id = randomUUID();
  await createOrderWhatsAppTemplate(id, data);
  await audit(req, "order_whatsapp_template_created", data.name);
  res.status(201).json({ id, ...data });
});

settingsRouter.put("/whatsapp-notification-templates/:id", async (req, res) => {
  const id = whatsAppTemplateId.parse(req.params.id);
  const data = (id === "announcement" ? announcementInput : id === "restock" ? restockWhatsAppInput : whatsAppTemplateInput).parse(req.body);
  if (!await updateOrderWhatsAppTemplate(id, data)) return void res.status(404).json({ error: "Template not found" });
  await audit(req, "order_whatsapp_template_updated", data.name);
  res.json({ id, ...data });
});

settingsRouter.delete("/whatsapp-notification-templates/:id", async (req, res) => {
  const id = whatsAppTemplateId.parse(req.params.id);
  if (!await removeOrderWhatsAppTemplate(id) && !isBuiltInWhatsAppTemplate(id)) {
    return void res.status(404).json({ error: "Template not found" });
  }
  await audit(req, "order_whatsapp_template_removed", id);
  res.json({ ok: true });
});

settingsRouter.post("/restock/notify", async (req, res) => {
  requirePerm(req, "settings.manage");
  const { ids, action } = z.object({
    ids: z.array(z.string().min(1).max(191)).min(1).max(restockLimit),
    action: z.enum(["preview", "email", "whatsapp"]),
  }).parse(req.body);
  const markets = scopeCodes(req);
  const locations = scopeLocations(req);
  const rows = await prisma.restockRequest.findMany({ where: {
    id: { in: ids }, market: markets ? { in: markets } : undefined,
    locationId: locations ? { in: locations } : undefined,
  } });
  if (rows.length !== new Set(ids).size) return void res.status(404).json({ error: "Request unavailable. Refresh the list." });
  const customers = await prisma.customer.findMany({
    where: { email: { in: rows.map(r => r.email) } }, select: { email: true, name: true },
  });
  const names = new Map(customers.map(c => [c.email?.toLowerCase(), c.name]));
  const values = rows.map(row => ({ row, fields: restockValues(row, names.get(row.email.toLowerCase())) }));
  res.setHeader("Cache-Control", "no-store");
  if (action === "whatsapp") {
    const template = (await listOrderWhatsAppTemplates()).find(t => t.id === "restock")!;
    const codes = await prisma.market.findMany({ where: { code: { in: rows.map(r => r.market) } }, select: { code: true, countries: true } });
    const countries = new Map(codes.map(m => [m.code, parseJson<string[]>(m.countries, [])]));
    return void res.json(values.map(({ row, fields }) => {
      const list = countries.get(row.market);
      return { id: row.id, country: list?.length === 1 ? list[0] : undefined,
        text: renderWhatsAppTemplate(template.body, { ...fields, "order.number": "", "pickup.at_location": "", "pickup.booking_link": "" }) };
    }));
  }
  const template = (await getOrderEmailTemplate("restock"))!;
  const messages = values.map(({ row, fields }) => ({ id: row.id, to: row.email, ...restockEmail(template, fields) }));
  if (action === "preview") return void res.json(messages);
  const results = [];
  for (const { id, ...message } of messages) {
    try {
      const result = await sendMail({ ...message, kind: "restock", templateName: template.name });
      results.push({ id, ...result });
    } catch {
      results.push({ id, status: "failed", error: "Could not send email" });
    }
  }
  res.json(results);
});

settingsRouter.get(["/restock", "/restock/export.csv"], async (req, res) => {
  requirePerm(req, "settings.manage");
  const d = restockQuery.parse(req.query);
  const markets = scopeCodes(req);
  const locations = scopeLocations(req);
  const scope = {
    market: markets ? { in: markets } : undefined,
    locationId: locations ? { in: locations } : undefined,
  };
  const where = { AND: [scope, requestFilters(d)] };
  const orderBy = [{ createdAt: "desc" as const }, { id: "desc" as const }];
  if (req.path.endsWith("/export.csv")) {
    res.set("Cache-Control", "private, no-store");
    res.attachment("bring-it-back-" + new Date().toISOString().slice(0, 10) + ".csv");
    res.type("text/csv; charset=utf-8");
    await pipeline(restockCsv(after => prisma.restockRequest.findMany({
      where, orderBy, take: 500, ...(after ? { cursor: { id: after }, skip: 1 } : {}),
    })), res);
    return;
  }
  const [rows, total, stores, countries] = await Promise.all([
    prisma.restockRequest.findMany({ where, orderBy, skip: (d.page - 1) * restockLimit, take: restockLimit }),
    prisma.restockRequest.count({ where }),
    prisma.restockRequest.groupBy({ by: ["market", "locationId", "locationName"], where: scope, orderBy: { market: "asc" } }),
    prisma.restockRequest.groupBy({ by: ["country"], where: scope, orderBy: { country: "asc" } }),
  ]);
  res.set("Cache-Control", "private, no-store").json({ rows, total, stores, countries: countries.map(c => c.country).filter(Boolean) });
});

async function prebookMarkets() {
  const markets = await prisma.market.findMany({ select: { id: true, code: true, name: true }, orderBy: { name: "asc" } });
  return Promise.all(markets.map(async m => ({ ...m, locations: await activeLocationsForMarket(prisma, m.id) })));
}

settingsRouter.get("/prebook", async (_req, res) => {
  res.json({ markets: await prebookMarkets(), ...await getSetting("prebook") });
});

settingsRouter.put("/prebook", async (req, res) => {
  const { rules } = z.object({ rules: z.array(z.object({
    market: z.string(), locationId: z.string().nullable(), enabled: z.boolean(), percent: z.number().int().min(1).max(100)
  })) }).parse(req.body);
  const markets = await prebookMarkets();
  const keys = new Set<string>();
  for (const rule of rules) {
    const market = markets.find(m => m.code === rule.market);
    const key = JSON.stringify([rule.market, rule.locationId]);
    if (!market || (rule.locationId !== null && !market.locations.some(l => l.id === rule.locationId)) || keys.has(key))
      return void res.status(400).json({ error: "Invalid or duplicate prebook location. Refresh settings." });
    keys.add(key);
  }
  await putSetting("prebook", { rules });
  await audit(req, "prebook_settings", String(rules.filter(r => r.enabled).length) + " active");
  res.json({ ok: true });
});

settingsRouter.get("/referrals", async (req, res) => {
  requirePerm(req, "settings.manage");
  res.json(await getSetting("referrals"));
});
const referralMoney = z.number().int().min(1).max(100_000_000);
const referralAmounts = z.object({ minimum: z.number().int().min(0).max(100_000_000), maximum: referralMoney, reward: referralMoney });
const referralSettings = z.object({
  enabled: z.boolean(),
  percent: z.number().int().min(1).max(99),
  days: z.number().int().min(0).max(365),
  amounts: z.object({ GBP: referralAmounts, USD: referralAmounts, CAD: referralAmounts }),
});
settingsRouter.put("/referrals", async (req, res) => {
  requirePerm(req, "settings.manage");
  const config = referralSettings.parse({ ...await getSetting("referrals"), ...referralSettings.partial().required({ enabled: true }).parse(req.body) });
  await putSetting("referrals", config);
  await audit(req, "referral_settings", config.enabled ? "enabled" : "disabled");
  res.json(config);
});

// Checkout behaviour. Automatic tax asks Stripe Tax for the tax on each order instead of using the fixed market rate.
settingsRouter.get("/checkout", async (_req, res) => {
  res.json({ ...(await getSetting("checkout")), stripeConfigured: !!process.env.STRIPE_SECRET_KEY });
});

settingsRouter.put("/checkout", async (req, res) => {
  const d = z.object({ automaticTax: z.boolean(), highValueMinor: z.number().int().min(0).max(100_000_000) }).parse(req.body);
  await putSetting("checkout", d);
  await audit(req, "checkout_settings", `automatic tax ${d.automaticTax ? "on" : "off"}`);
  res.json(d);
});
