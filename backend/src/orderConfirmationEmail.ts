import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import sharp from "sharp";
import { prisma } from "./db.js";
import { imageFiles, UPLOAD_DIR } from "./storage.js";
import { addressLines, esc, summary, type EmailOrder } from "./emails.js";
import { storeName } from "./mail.js";

export const storeInstagram = "https://www.instagram.com/uutsavvibe/";
const accent = "#b64900";
const logoFile = new URL("../assets/utsavvibe-logo.png", import.meta.url);
const logo = existsSync(logoFile) ? {
  filename: "utsavvibe-logo.png", content: readFileSync(logoFile), cid: "utsavvibe-confirmation-logo", contentType: "image/png",
} : null;

type InlineImage = NonNullable<typeof logo>;
const imageSource = (image: InlineImage, preview: boolean) =>
  preview ? `data:image/png;base64,${image.content.toString("base64")}` : `cid:${image.cid}`;

export async function loadConfirmationImages(items: ReadonlyArray<{ variantId: string | null }>) {
  const variantIds = [...new Set(items.flatMap(({ variantId }) => variantId ? [variantId] : []))];
  const variants = await prisma.variant.findMany({
    where: { id: { in: variantIds } },
    select: { id: true, imageId: true, product: { select: { images: { orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true } } } } },
  });
  const byVariant = new Map(variants.map(({ id, imageId, product }) =>
    [id, product.images.find((image) => image.id === imageId)?.id ?? product.images[0]?.id]));
  const itemImages = items.map(({ variantId }) => variantId ? byVariant.get(variantId) : undefined);
  const ids = [...new Set(itemImages.flatMap((id) => id && /^[a-z0-9]+$/i.test(id) ? [id] : []))].slice(0, 24);
  const files = new Map(await Promise.all(ids.map(async (id) => {
    try {
      const filename = imageFiles(id)[1];
      const content = await sharp(path.join(UPLOAD_DIR, filename)).resize(96, 96, { fit: "cover" }).png().toBuffer();
      const key = createHash("sha256").update(id).digest("hex").slice(0, 24);
      return [id, { filename: `product-${key}.png`, content, cid: `product-${key}@utsavvibe`, contentType: "image/png" } satisfies InlineImage] as const;
    } catch {
      return [id, null] as const;
    }
  })));
  return itemImages.map((id) => (id && files.get(id)) || null);
}

export const confirmationFooter = `<div style="margin-top:30px;padding-top:12px;border-top:1px solid #e4e4e4;font-size:13px;color:#666">
  <p style="margin:0 0 12px">If you have any questions, simply reply to this email or contact us at <a href="tel:+14169046555" style="font-weight:bold;color:#444">+1 416-904-6555</a> or <a href="mailto:utsavvibe@gmail.com" style="font-weight:bold;color:#444">utsavvibe@gmail.com</a>.</p>
  <p style="margin:0">Thank you again for supporting <strong style="color:#444">Utsav Vibe</strong>. We look forward to welcoming you this Ganesh Chaturthi!</p>
</div>`;

export const confirmationLayout = (message: string) => `<div data-email-layout="order-confirmation-v2">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px">
  <tr>
    <td>{{store.logo}}</td>
    <td align="right" style="font-size:13px;color:#666">ORDER #{{order.number}}</td>
  </tr>
</table>

${message}

<p data-order-section="order-link" style="margin:24px 0 10px">
  <a href="{{order.link}}" style="background:#b64900;color:#ffffff;font-weight:bold;text-decoration:none;display:inline-block;padding:14px 24px;border-radius:4px">View your order</a>
</p>
<p data-order-section="store-link" style="margin:0 0 24px">
  <span data-order-section="order-link">or </span><a href="{{store.link}}" style="color:#b64900">Visit our store</a>
</p>

<h2 style="font-size:18px;margin:32px 0 8px">Order summary</h2>
<div>{{order.summary}}</div>

<h2 style="font-size:18px;margin:32px 0 8px">Customer information</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
  <tr>
    <td width="54%" valign="top" style="padding-right:12px">
      <h3 style="font-size:16px;margin:0 0 8px">Contact and shipping</h3>
      <div>{{customer.details}}</div>
    </td>
    <td valign="top">
      <h3 style="font-size:16px;margin:0 0 8px">Payment</h3>
      <div>{{payment.details}}</div>
    </td>
  </tr>
</table>

${confirmationFooter}
</div>`;

const sectionTitle = (title: string) => `<h2 style="font-size:16px;margin:28px 0 8px;color:#191919">${esc(title)}</h2>`;
const link = (label: string, url: string, style = `color:${accent}`) => `<a href="${esc(url)}" style="${style}">${esc(label)}</a>`;

export function renderConfirmationCopy(message: string, fallbackHeading?: string) {
  const headline = (title: string) => `<h1 style="font-size:24px;margin:0 0 14px">${esc(title)}</h1>`;
  const paragraph = (lines: string[]) => {
    if (!lines.length) return "";
    if (lines.every((line) => line.startsWith("- "))) {
      return `<ul style="margin:0 0 14px;padding-left:22px">${lines.map((line) => `<li>${esc(line.slice(2))}</li>`).join("")}</ul>`;
    }
    const contents = lines.map((line) => line === `Instagram: ${storeInstagram}`
      ? `Instagram: ${link("@uutsavvibe", storeInstagram)}`
      : esc(line)).join("<br>");
    return `<p style="margin:0 0 14px">${contents}</p>`;
  };
  const blocks = message.split(/\r?\n[^\S\r\n]*\r?\n/);
  const hasHeading = blocks[0]?.startsWith("## ");
  return (hasHeading || !fallbackHeading ? "" : headline(fallbackHeading)) + blocks.map((block, index) => {
    const lines = block.split(/\r?\n/);
    const [first, ...rest] = lines;
    if (!first.startsWith("## ")) return paragraph(lines);
    return (index === 0 ? headline(first.slice(3)) : sectionTitle(first.slice(3))) + paragraph(rest);
  }).join("");
}

const paymentMethods: Record<string, string> = {
  stripe: "Card via Stripe", cash: "Cash", bank_transfer: "Bank transfer", gift_card: "Gift card", other: "Other",
};
const paymentStatuses: Record<string, string> = {
  paid: "Paid", pending: "Payment pending", failed: "Payment failed", refunded: "Refunded", partially_refunded: "Partially refunded",
};

export function confirmationContent(order: EmailOrder, options: {
  phone: string | null; paymentStatus: string; paymentMethod: string | null; formattedTotal: string;
  orderStatus: string; pickup: boolean; funded: string | null; outstanding: string;
  preview: boolean; thumbnails: ReadonlyArray<InlineImage | null>;
}) {
  const { phone, paymentStatus, paymentMethod, formattedTotal, orderStatus, pickup, funded, outstanding, preview, thumbnails } = options;
  const logoSrc = logo ? imageSource(logo, preview) : "";
  const thumbnailSources = thumbnails.map((file) => file ? imageSource(file, preview) : null);
  const address = addressLines({ ...order, shippingName: "" });
  const contact = [order.customer?.name || order.shippingName, order.customer?.email, phone].filter(Boolean);
  const method = paymentMethod && Object.hasOwn(paymentMethods, paymentMethod) ? paymentMethods[paymentMethod] : null;
  const due = orderStatus !== "cancelled" && (paymentStatus === "pending" || paymentStatus === "failed");
  const amountLabel = paymentStatus === "paid" ? "Amount paid" : due ? (pickup ? "Balance due at pickup" : funded ? "Balance due" : "Amount due") : "";
  const amount = due ? outstanding : formattedTotal;
  const statusLabel = Object.hasOwn(paymentStatuses, paymentStatus) ? paymentStatuses[paymentStatus] : "Payment status unavailable";
  const payment = [funded ? "Partially paid" : statusLabel, method,
    funded && `Amount received: ${funded}`, amountLabel && `${amountLabel}: ${amount}`,
  ].filter(Boolean);
  return {
    blocks: {
      "store.logo": logoSrc ? `<img src="${esc(logoSrc)}" alt="${esc(storeName())}" width="116" style="display:block;width:116px">`
        : `<b style="color:${accent};font-size:22px">${esc(storeName())}</b>`,
      "order.summary": summary(order, thumbnailSources) + (amountLabel && !funded ? `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px">
  <tr>
    <td style="padding:4px 0">${esc(amountLabel)}</td>
    <td align="right" style="padding:4px 0;font-weight:bold${due ? ";color:#a52722" : ""}">${esc(amount)} ${esc(order.currency)}</td>
  </tr>
</table>` : ""),
      "customer.details": [
        contact.map(esc).join("<br>"),
        address.length ? `<p style="margin:10px 0 0"><strong>Shipping address</strong><br>${[order.shippingName, ...address].filter(Boolean).map(esc).join("<br>")}</p>` : "",
      ].join(""),
      "payment.details": payment.map(esc).join("<br>"),
    },
    sources: new Set([logoSrc, ...thumbnailSources].filter((src): src is string => !!src)),
    attachments: preview ? [] : [...new Set([logo, ...thumbnails].filter((file): file is InlineImage => !!file))],
  };
}

export function wrapConfirmationEmail(subject: string, message: { html: string; text: string }) {
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#fff;font:15px/1.6 Arial,sans-serif;color:#272727">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(subject)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 20px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;text-align:left">
<tr><td>${message.html}</td></tr>
</table></td></tr></table></body></html>`;
  return { html, text: message.text };
}
