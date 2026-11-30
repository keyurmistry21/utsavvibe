import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { prisma, parseJson } from "./db.js";
import { esc } from "./emails.js";
import { storeName } from "./mail.js";
import { marketOfLocation } from "./stock.js";

// Customer notices sent from the Orders list: order reminder, pickup ready, delivered, and the invoice (PDF attached).
// Layout: "Clean and centred" email, "Classic" invoice. The footer and the pickup block show only the store the order belongs to.
export type NoticeType = "reminder" | "pickup" | "delivered" | "invoice";
export const NOTICE_TYPES: NoticeType[] = ["reminder", "pickup", "delivered", "invoice"];
export const NOTICE_KIND: Record<NoticeType, string> = { reminder: "order_reminder", pickup: "pickup_ready", delivered: "order_delivered", invoice: "invoice" };

const LOGO_PATH = path.resolve(process.cwd(), "assets", "utsavvibe-logo.png");
export const logoAttachment = () => (fs.existsSync(LOGO_PATH) ? [{ filename: "utsavvibe-logo.png", path: LOGO_PATH, cid: "logo" }] : []);

const include = { items: true, customer: true, market: { include: { regions: true } } } as const;
export const loadNoticeOrder = (id: string) => prisma.order.findUnique({ where: { id }, include });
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
const firstName = (o: O) => (o.customer?.name ?? "").trim().split(/\s+/)[0] || "there";
const orderUrl = (o: O) => `${process.env.STOREFRONT_URL ?? ""}/${o.market.code.toLowerCase()}/order/${o.number}`;
export const invoiceNumber = (o: { number: number }) => `UV-${o.number}`;

const COPY: Record<NoticeType, (o: O, place: Place | null) => { subject: string; preheader: string; heading: string; intro: string; button: string; link: string; pickup: boolean }> = {
  reminder: (o) => ({ subject: `A reminder about your ${storeName()} order #${o.number}`, preheader: "Your order is waiting for you.", heading: "Your order is waiting for you", intro: `Hi ${esc(firstName(o))}, this is a friendly reminder that your order is still waiting to be picked up. Please collect it from the store below when it suits you.`, button: "View my order", link: orderUrl(o), pickup: true }),
  pickup: (o, p) => ({ subject: `Your ${storeName()} order #${o.number} is ready for pickup`, preheader: "Come by whenever the store is open.", heading: "Your order is ready for pickup", intro: `Hi ${esc(firstName(o))}, good news: your order is packed and ready. Please bring this email or your order number when you come.`, button: "Get directions", link: p ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.oneLine)}` : orderUrl(o), pickup: true }),
  delivered: (o) => ({ subject: `Your ${storeName()} order #${o.number} has been delivered`, preheader: "We hope it brings joy to your celebration.", heading: "Your order has been delivered", intro: `Hi ${esc(firstName(o))}, your order has been handed over. We hope it brings joy to your celebration. If anything is not right, just reply to this email.`, button: "View my order", link: orderUrl(o), pickup: false }),
  invoice: (o) => ({ subject: `Your ${storeName()} invoice ${invoiceNumber(o)}`, preheader: "Your invoice is attached as a PDF.", heading: "Here is your invoice", intro: `Hi ${esc(firstName(o))}, thank you for your order. Your invoice is attached to this email as a PDF for your records.`, button: "View my order", link: orderUrl(o), pickup: false }),
};

const C = { ink: "#2b2218", muted: "#8c7a68", line: "#eadfd3", accent: "#f97203", box: "#fffaf4" };

function emailHtml(o: O, place: Place | null, t: NoticeType) {
  const c = COPY[t](o, place);
  const row = (l: string, v: string, bold = false) => `<tr><td style="padding:4px 0;${bold ? "font-weight:700;border-top:1px solid " + C.line + ";" : "color:" + C.muted + ";"}">${l}</td><td align="right" style="padding:4px 0;${bold ? "font-weight:700;border-top:1px solid " + C.line + ";" : ""}">${v}</td></tr>`;
  const items = o.items.map((i) => `<tr><td style="padding:4px 0">${i.quantity} × ${esc(i.title)}</td><td align="right" style="padding:4px 0">${fmt(i.unitPrice * i.quantity, o.currency)}</td></tr>`).join("");
  const incl = o.market.taxInclusive ? " (included)" : "";
  const totals = [
    row("Subtotal", fmt(o.subtotal, o.currency)),
    o.discount > 0 ? row(`Discount${o.discountNote ? ` (${esc(o.discountNote)})` : ""}`, `−${fmt(o.discount, o.currency)}`) : "",
    o.shipping > 0 ? row("Shipping", fmt(o.shipping, o.currency)) : "",
    ...taxParts(o).map((p) => row(`${esc(p.name)}${incl}`, fmt(p.amount, o.currency))),
    row(o.paymentStatus === "paid" ? "Total paid" : "Total", `${fmt(o.total, o.currency)} ${esc(o.currency)}`, true),
  ].join("");
  const pickup = c.pickup && place ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0;text-align:left"><tr><td style="border-left:4px solid ${C.accent};background:#fff6ec;padding:12px 16px;font-size:14px;line-height:1.55"><b>Pickup at ${esc(place.name)}</b><br>${place.lines.map(esc).join("<br>")}</td></tr></table>` : "";
  const pdf = t === "invoice" ? `<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:14px auto"><tr><td style="border:1px solid ${C.line};border-radius:10px;padding:10px 16px;font-size:13px"><b style="color:#e8432e">PDF</b> &nbsp; <b>Invoice-${invoiceNumber(o)}.pdf</b> <span style="color:${C.muted}">attached</span></td></tr></table>` : "";
  const site = process.env.STOREFRONT_URL ?? "";
  return `<!doctype html><html><body style="margin:0;background:#f4f1ec;font-family:Arial,Helvetica,sans-serif;color:${C.ink}">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(c.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#ffffff">
<tr><td align="center" style="padding:34px 40px 8px"><img src="cid:logo" alt="${esc(storeName())}" height="54" style="display:block;height:54px;width:auto;border:0"></td></tr>
<tr><td align="center" style="padding:14px 40px 0;text-align:center">
<h1 style="margin:0 0 12px;font:700 24px/1.25 Georgia,'Times New Roman',serif;color:${C.ink}">${esc(c.heading)}</h1>
<p style="margin:0 0 6px;font-size:15px;line-height:1.6">${c.intro}</p>
${pdf}${pickup}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0;border:1px solid ${C.line};border-radius:10px;background:${C.box};text-align:left;font-size:13.5px"><tr><td style="padding:12px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:2px 0;font-weight:700">Order #${o.number}</td><td align="right" style="color:${C.muted}">${dateStr(o.createdAt)}</td></tr>${items}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px">${totals}</table>
</td></tr></table>
<p style="margin:20px 0 6px"><a href="${esc(c.link)}" style="display:inline-block;background:${C.accent};color:#ffffff;text-decoration:none;font-weight:700;padding:13px 28px;border-radius:8px;font-size:14px">${esc(c.button)}</a></p>
</td></tr>
<tr><td align="center" style="padding:26px 40px 30px;border-top:1px solid #eee;margin-top:20px;font-size:12px;line-height:1.6;color:${C.muted};text-align:center">
${esc(storeName())} · Celebrating tradition, one festival at a time.${place ? `<br>${esc(place.name)}: ${esc(place.oneLine)}` : ""}${site ? `<br>${esc(site.replace(/^https?:\/\//, ""))}` : ""}<br>Questions? Just reply to this email.
</td></tr></table></td></tr></table></body></html>`;
}

function emailText(o: O, place: Place | null, t: NoticeType) {
  const c = COPY[t](o, place);
  const incl = o.market.taxInclusive ? " (included)" : "";
  return [
    c.heading, "", c.intro.replace(/&[a-z]+;/g, ""), "",
    c.pickup && place ? `Pickup at ${place.name}\n${place.lines.join("\n")}\n` : "",
    `Order #${o.number} · ${dateStr(o.createdAt)}`,
    ...o.items.map((i) => `- ${i.quantity} × ${i.title}   ${fmt(i.unitPrice * i.quantity, o.currency)}`),
    "", `Subtotal: ${fmt(o.subtotal, o.currency)}`,
    ...taxParts(o).map((p) => `${p.name}${incl}: ${fmt(p.amount, o.currency)}`),
    `${o.paymentStatus === "paid" ? "Total paid" : "Total"}: ${fmt(o.total, o.currency)} ${o.currency}`, "",
    `${c.button}: ${c.link}`, "", `${storeName()}${place ? ` · ${place.name}: ${place.oneLine}` : ""}`,
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");
}

export async function buildNotice(o: O, t: NoticeType) {
  const place = await pickupPlace(o);
  const c = COPY[t](o, place);
  const attachments: { filename: string; content?: Buffer; path?: string; cid?: string; contentType?: string }[] = [...logoAttachment()];
  if (t === "invoice") attachments.push({ filename: `Invoice-${invoiceNumber(o)}.pdf`, content: await invoicePdf(o, place), contentType: "application/pdf" });
  return { subject: c.subject, html: emailHtml(o, place, t), text: emailText(o, place, t), attachments };
}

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
    line("Subtotal", fmt(o.subtotal, o.currency));
    if (o.discount > 0) line(`Discount${o.discountNote ? ` (${o.discountNote})` : ""}`, `-${fmt(o.discount, o.currency)}`);
    if (o.shipping > 0) line("Shipping", fmt(o.shipping, o.currency));
    for (const p of taxParts(o)) line(`${p.name}${incl}`, fmt(p.amount, o.currency));
    doc.moveTo(R - 290, y).lineTo(R, y).lineWidth(1).strokeColor("#2b2218").stroke(); y += 8;
    line(o.paymentStatus === "paid" ? "Total paid" : "Total", `${fmt(o.total, o.currency)} ${o.currency}`, true);

    if (o.paymentStatus === "paid") { doc.save().rotate(-4, { origin: [L + 40, y + 10] }); doc.roundedRect(L, y - 4, 70, 24, 3).lineWidth(1.5).strokeColor("#1f9d55").stroke(); doc.fillColor("#1f9d55").font("Helvetica-Bold").fontSize(11).text("PAID", L, y + 3, { width: 70, align: "center", characterSpacing: 2 }); doc.restore(); }
    const gst = process.env.GST_HST_NUMBER;
    doc.fillColor(mute).font("Helvetica").fontSize(8.5);
    if (gst) doc.text(`GST/HST registration no. ${gst}`, L, 760, { width: W });
    doc.text(`Thank you for celebrating with ${storeName()}.${place ? `  ${place.name}: ${place.oneLine}` : ""}`, L, gst ? 774 : 768, { width: W, align: "center" });
    doc.end();
  });
}
