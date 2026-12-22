import { partialPayment } from "./emails.js";
import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import type { Prisma } from "@prisma/client";
import { prisma, parseJson } from "./db.js";
import { storeName } from "./mail.js";
import { marketOfLocation } from "./stock.js";

// Preserve old notice IDs for existing callers.
export type NoticeType = "reminder" | "pickup" | "delivered" | "invoice";
export const NOTICE_KIND: Record<NoticeType, string> = { reminder: "order_reminder", pickup: "pickup_ready", delivered: "order_delivered", invoice: "invoice" };

const LOGO_PATH = path.resolve(process.cwd(), "assets", "utsavvibe-logo.png");

const include = { items: true, customer: true, market: { include: { regions: true } } } as const;
export const loadNoticeOrder = (id: string) => prisma.order.findUnique({ where: { id }, include });
export const loadNoticeOrders = (where: Prisma.OrderWhereInput) => prisma.order.findMany({ where, include });
type O = NonNullable<Awaited<ReturnType<typeof loadNoticeOrder>>>;

const fmt = (minor: number, currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).format(minor / 100);
const dateStr = (d: Date) => d.toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" });
const countryName = (c: string) => { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(c.toUpperCase()) ?? c; } catch { return c; } };

export type Place = { name: string; lines: string[]; oneLine: string };

/** The store this order belongs to: its own location, else a location of its market (default first), else the default location. */
export async function pickupPlace(o: O): Promise<Place | null> {
  let loc = o.locationId ? await prisma.location.findUnique({ where: { id: o.locationId } }) : null;
  if (!loc) {
    const all = await prisma.location.findMany({ where: { active: true }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
    for (const l of all) if ((await marketOfLocation(prisma, l)) === o.marketId) { loc = l; break; }
    loc ??= all.find((l) => l.isDefault) ?? all[0] ?? null;
  }
  if (!loc) return null;
  const lines = [loc.company, [loc.line1, loc.line2].filter(Boolean).join(", "), [loc.city, loc.region, loc.postcode].filter(Boolean).join(", "), loc.country ? countryName(loc.country) : ""].filter((x) => x && x.trim());
  return { name: loc.name, lines, oneLine: lines.join(", ") };
}

const taxParts = (o: O): { name: string; amount: number }[] => { const p = parseJson<{ name: string; amount: number }[]>(o.taxBreakdown ?? "[]", []); return Array.isArray(p) && p.length ? p : o.tax ? [{ name: "Tax", amount: o.tax }] : []; };
export const invoiceNumber = (o: { number: number }) => `UV-${o.number}`;

/** "Classic" invoice, A4. Shows the pickup store of the order and each tax line (GST, HST, PST, QST) as charged. */
export function invoicePdf(o: O, place: Place | null): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: `Invoice ${invoiceNumber(o)}`, Author: storeName() } });
    const chunks: Buffer[] = [];
    doc.on("data", (b: Buffer) => chunks.push(b)); doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject);
    const L = 48, R = 595 - 48, W = R - L, ink = "#2b2218", mute = "#8c7a68", acc = "#f97203";
    if (fs.existsSync(LOGO_PATH)) doc.image(LOGO_PATH, L, 44, { height: 52 });
    doc.fillColor(acc).font("Helvetica-Bold").fontSize(26).text("INVOICE", L, 54, { width: W, align: "right", characterSpacing: 1 });
    doc.moveTo(L, 108).lineTo(R, 108).lineWidth(3).strokeColor(acc).stroke();

    // three columns: invoice facts, billed to, pickup
    let y = 124;
    const col = (x: number, w: number, label: string, lines: string[]) => {
      doc.fillColor(mute).font("Helvetica-Bold").fontSize(7.5).text(label.toUpperCase(), x, y, { width: w, characterSpacing: 1 });
      doc.fillColor(ink).font("Helvetica").fontSize(10).text(lines.filter(Boolean).join("\n"), x, y + 12, { width: w, lineGap: 2 });
    };
    const addr = parseJson<Record<string, string>>(o.shippingAddress, {});
    col(L, 150, "Invoice no.", [invoiceNumber(o), "", "Date", dateStr(o.createdAt)]);
    col(L + 170, 160, "Billed to", [o.customer?.name ?? o.shippingName, o.customer?.email ?? "", [addr.city, addr.region].filter(Boolean).join(", ")]);
    col(L + 350, W - 350, "Pickup at", place ? [place.name, ...place.lines] : ["—"]);
    y += 96;

    // items table
    const colQty = L + W - 190, colUnit = L + W - 130, colAmt = L + W - 60;
    doc.rect(L, y, W, 22).fill("#fff3e6");
    doc.fillColor("#8a4a00").font("Helvetica-Bold").fontSize(8);
    doc.text("ITEM", L + 8, y + 7); doc.text("QTY", colQty, y + 7, { width: 40, align: "right" }); doc.text("PRICE", colUnit, y + 7, { width: 56, align: "right" }); doc.text("AMOUNT", colAmt - 12, y + 7, { width: 72, align: "right" });
    y += 28;
    doc.font("Helvetica").fontSize(10).fillColor(ink);
    for (const i of o.items) {
      const h = doc.heightOfString(i.title, { width: colQty - L - 20 });
      doc.fillColor(ink).text(i.title, L + 8, y, { width: colQty - L - 20 });
      doc.text(String(i.quantity), colQty, y, { width: 40, align: "right" }); doc.text(fmt(i.unitPrice, o.currency), colUnit, y, { width: 56, align: "right" }); doc.text(fmt(i.unitPrice * i.quantity, o.currency), colAmt - 12, y, { width: 72, align: "right" });
      y += Math.max(h, 12) + 9;
      doc.moveTo(L, y - 4).lineTo(R, y - 4).lineWidth(0.5).strokeColor("#eadfd3").stroke();
      if (y > 700) { doc.addPage(); y = 60; }
    }
    // totals, one tax line each
    y += 10;
    const incl = o.market.taxInclusive ? " (included)" : "";
    const line = (label: string, value: string, bold = false) => {
      doc.fillColor(bold ? ink : mute).font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 13 : 10).text(label, R - 290, y, { width: 160, align: "right" });
      doc.fillColor(ink).text(value, R - 124, y, { width: 124, align: "right" });
      y += bold ? 22 : 16;
    };
    const payment = partialPayment(o);
    if (payment && y + 120 + 16 * taxParts(o).length > 750) { doc.addPage(); y = 60; }
    line("Subtotal", fmt(o.subtotal, o.currency));
    if (o.discount > 0) line(`Discount${o.discountNote ? ` (${o.discountNote})` : ""}`, `-${fmt(o.discount, o.currency)}`);
    if (o.shipping > 0) line("Shipping", fmt(o.shipping, o.currency));
    for (const p of taxParts(o)) line(`${p.name}${incl}`, fmt(p.amount, o.currency));
    doc.moveTo(R - 290, y).lineTo(R, y).lineWidth(1).strokeColor("#2b2218").stroke(); y += 8;
    line(o.paymentStatus === "paid" ? "Total paid" : "Total", `${fmt(o.total, o.currency)} ${o.currency}`, true);
    if (payment) {
      line("Amount paid", fmt(payment.paid, o.currency));
      line("Balance due", fmt(payment.due, o.currency), true);
    }

    if (o.paymentStatus === "paid") { doc.save().rotate(-4, { origin: [L + 40, y + 10] }); doc.roundedRect(L, y - 4, 70, 24, 3).lineWidth(1.5).strokeColor("#1f9d55").stroke(); doc.fillColor("#1f9d55").font("Helvetica-Bold").fontSize(11).text("PAID", L, y + 3, { width: 70, align: "center", characterSpacing: 2 }); doc.restore(); }
    const gst = process.env.GST_HST_NUMBER;
    doc.fillColor(mute).font("Helvetica").fontSize(8.5);
    if (gst) doc.text(`GST/HST registration no. ${gst}`, L, 760, { width: W });
    doc.text(`Thank you for celebrating with ${storeName()}.${place ? `  ${place.name}: ${place.oneLine}` : ""}`, L, gst ? 774 : 768, { width: W, align: "center" });
    doc.end();
  });
}
