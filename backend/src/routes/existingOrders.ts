import { importedFilters, importedSorts, type ImportedOptions } from "../../../shared/existingOrderList.js";
import express, { Router } from "express";
import { z } from "zod";
import type { ExistingOrder } from "@prisma/client";
import { prisma } from "../db.js";
import { ownOrdersId, scopeCodes, scopeLocations } from "../auth.js";
import { parseCsv } from "../shopifyImport.js";
import { audit } from "../audit.js";
import { announcementValues, announcementEmail } from "../announcement.js";
import { getOrderEmailTemplate } from "../orderEmailTemplates.js";
import { listOrderWhatsAppTemplates } from "../orderWhatsAppTemplates.js";
import { renderWhatsAppMessage } from "../../../shared/whatsappTemplates.js";
import { sendMail } from "../mail.js";

export const existingOrders = Router();
existingOrders.use((req, res, next) => {
  if (ownOrdersId(req) || scopeCodes(req) || scopeLocations(req))
    return void res.status(403).json({ error: "Imported orders require access to all orders and locations." });
  res.setHeader("Cache-Control", "no-store");
  next();
});

function orderDate(raw: string) {
  // Excel's US export uses M/D/YYYY and an unpadded hour.
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw);
  if (!match) return raw;
  const [, month, day, year, hour = "0", minute = "00", second = "00"] = match;
  return year + "-" + month.padStart(2, "0") + "-" + day.padStart(2, "0") + " " + hour.padStart(2, "0") + ":" + minute + ":" + second;
}

export function shopifyOrders(csv: string) {
  const [header = [], ...lines] = parseCsv(csv);
  const columns = new Map(header.map((h, i) => [h.trim().toLowerCase(), i]));
  if (!columns.has("name") || !columns.has("created at") || !["financial status", "lineitem name", "email"].some(key => columns.has(key))) return [];
  const orders = new Map<string, ExistingOrder>();
  for (const line of lines) {
    const get = (key: string) => line[columns.get(key) ?? -1]?.trim() || "";
    const number = get("name");
    if (!line.some(value => value.trim())) continue;
    if (!number || number.length > 150) return [];
    const key = number.toLowerCase();
    let row = orders.get(key);
    if (!row) {
      const placed = orderDate(get("created at"));
      row = {
        number, name: get("billing name") || get("shipping name"), email: get("email"),
        phone: (get("phone") || get("billing phone") || get("shipping phone")).replace(/^'/, ""),
        country: ((!get("phone") && !get("billing phone") ? get("shipping country") : get("billing country")) || get("shipping country") || get("country")).toUpperCase().replace(/^USA$/, "US"),
        placed, street: get("billing street"), city: get("billing city"),
        province: get("billing province name") || get("billing province"), zip: get("billing zip").replace(/^'/, ""),
        tags: get("tags"), year: get("year") || placed.match(/^\d{4}/)?.[0] || "", customerType: get("repeat customer"),
        payment: get("financial status"), fulfillment: get("fulfillment status"),
        total: get("total"), currency: get("currency"), products: "", marketing: get("accepts marketing").toLowerCase(),
      };
      if (Object.entries(row).some(([field, value]) => value.length > (field === "tags" ? 2048 : 191))) return [];
      orders.set(key, row);
    }
    const product = get("lineitem name");
    if (product) row.products += (row.products ? ", " : "") + (get("lineitem quantity") ? get("lineitem quantity") + " x " : "") + product;
  }
  return [...orders.values()];
}

existingOrders.post("/import", express.text({ type: "text/csv", limit: "10mb" }), async (req, res) => {
  const rows = shopifyOrders(typeof req.body === "string" ? req.body : "");
  if (!rows.length) return void res.status(400).json({ error: "Check your Shopify Orders CSV. Include Name, Created at and at least one of Email, Lineitem name or Financial Status. Every row needs an order name." });
  await saveOrders(rows);
  await audit(req, "shopify_orders_imported", String(rows.length));
  res.json({ count: rows.length });
});

export async function saveOrders(rows: ExistingOrder[]) {
  await prisma.$transaction(async tx => {
    for (let i = 0; i < rows.length; i += 250) {
      const data = rows.slice(i, i + 250);
      await tx.existingOrder.deleteMany({ where: { number: { in: data.map(r => r.number) } } });
      await tx.existingOrder.createMany({ data });
    }
  }, { timeout: 60000 });
}

existingOrders.get("/", async (req, res) => {
  const { q, page, sort, dir } = z.object({
    q: z.string().trim().max(191).default(""),
    sort: z.enum(importedSorts).default("placed"),
    dir: z.enum(["asc", "desc"]).default("desc"),
    page: z.coerce.number().int().min(1).max(100000).default(1),
  }).parse(req.query);
  const conditions = importedFilters.flatMap(key => {
    const raw = req.query[key];
    if (raw === undefined) return [];
    const values = z.array(z.string().max(191)).max(200).parse(Array.isArray(raw) ? raw : [raw]);
    return [{ [key]: req.query[key + "Op"] === "is_not" ? { notIn: values } : { in: values } }];
  });
  const contains = q.replace(/[\\%_]/g, "\\$&");
  const where = { AND: conditions, ...(q && { OR: [
    { number: { contains } }, { name: { contains } }, { email: { contains } }, { phone: { contains } }, { products: { contains } },
    { tags: { contains } }, { street: { contains } }, { city: { contains } }, { province: { contains } }, { zip: { contains } },
  ] }) };
  const db = prisma.existingOrder;
  const options: ImportedOptions = {};
  const [rows, count] = await Promise.all([
    db.findMany({ where, orderBy: [{ [sort]: dir }, { number: dir }], take: 50, skip: (page - 1) * 50 }),
    db.count({ where }),
    ...importedFilters.map(async key => {
      const groups = await db.groupBy({ by: [key] });
      options[key] = groups.map(row => row[key]).sort();
    }),
  ]);
  res.json({ rows, count, options });
});

existingOrders.post("/announce", async (req, res) => {
  const { numbers, channel } = z.object({
    numbers: z.array(z.string().max(150)).min(1).max(50), channel: z.enum(["email", "whatsapp"]),
  }).parse(req.body);
  const rows = await prisma.existingOrder.findMany({ where: { number: { in: numbers } }, orderBy: { placed: "desc" } });
  if (channel === "whatsapp") {
    const template = (await listOrderWhatsAppTemplates()).find(t => t.id === "announcement")!;
    return void res.json(rows.map(row => ({
      number: row.number, phone: row.phone, country: row.country,
      text: renderWhatsAppMessage(template, { ...announcementValues(row), "customer.greeting": "",
        "pickup.location": "", "pickup.at_location": "", "pickup.booking_link": "" }),
    })));
  }
  const template = (await getOrderEmailTemplate("announcement"))!;
  const seen = new Set<string>();
  const results = [];
  for (const row of rows) {
    const to = row.email.toLowerCase();
    if (!z.string().email().safeParse(to).success || seen.has(to)) {
      results.push({ number: row.number, status: "invalid or duplicate address" });
      continue;
    }
    seen.add(to);
    try {
      const result = await sendMail({ to, kind: "announcement", templateName: template.name, ...announcementEmail(template, row) });
      results.push({ number: row.number, status: result.status });
    } catch {
      results.push({ number: row.number, status: "failed" });
    }
  }
  await audit(req, "existing_order_announcements", String(results.filter(r => r.status === "sent").length));
  res.json(results);
});
