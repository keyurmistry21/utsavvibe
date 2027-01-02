import { parseJson, prisma } from "./db.js";
import { addressLines, partialPayment, esc, layout, summary, textSummary, type EmailOrder } from "./emails.js";
import { storeName, mailSubject } from "./mail.js";
import { invoiceNumber, invoicePdf, loadNoticeOrder, pickupPlace, type Place } from "./notices.js";
import { confirmationContent, confirmationFooter, confirmationLayout, loadConfirmationImages, renderConfirmationCopy, storeInstagram, wrapConfirmationEmail } from "./orderConfirmationEmail.js";
import { isEmailHtml, renderEmailHtml } from "./emailTemplateHtml.js";

export type OrderForEmail = NonNullable<Awaited<ReturnType<typeof loadNoticeOrder>>>;
type Template = { id: string; name: string; subject: string; body: string };
type TemplateOrder = EmailOrder & Pick<OrderForEmail,
  "createdAt" | "status" | "paymentStatus" | "paymentMethod" | "manualPaidAmount" | "tags" | "carrier" | "trackingNumber" | "trackingUrl" | "refundedAmount"
> & { customer: (NonNullable<EmailOrder["customer"]> & { phone: string | null }) | null };
export const pickupInvitationTemplate = "pickup_booking_invitation";
export const pickupConfirmationTemplate = "pickup_booking_confirmation";
export const usesPickupBookingLink = (template: Template) => template.id === pickupInvitationTemplate || /\{\{\s*pickup\.booking_link\s*\}\}/.test(template.body);
export type PickupEmailDetails = {
  bookingLink?: string; address?: string; date?: string; time?: string;
  contact?: { name: string; email: string; phone: string };
};

const greeting = "Hi {{customer.first_name}},\n\n";
const confirmationHeading = {
  "pre-booking": "Thank you for your pre-booking!",
  standard: "Thank you for your order!",
};
const confirmationSteps = {
  "pickup-pending": [
    "If you selected pickup, please wait for your pickup confirmation before visiting the warehouse.",
    "When your items are ready for pickup, we'll send you an email with:",
    "- Pickup confirmation\n- Warehouse address\n- Pickup hours",
  ].join("\n\n"),
  "order-pending": "We'll email you when your order ships or is ready for pickup.",
  "order-status": "You can view the latest order status on your order page.",
};
const confirmationHeadingsHtml = Object.entries(confirmationHeading).map(([section, copy]) =>
  `<h1 data-order-section="${section}" style="font-size:24px;margin:0 0 14px">${copy}</h1>`).join("\n");
const confirmationStepsHtml = Object.entries(confirmationSteps).map(([section, copy]) =>
  `<div data-order-section="${section}">\n${renderConfirmationCopy(copy).replace(/><(?=p|ul|li|\/ul)/g, ">\n<")}\n</div>`).join("\n\n");
const legacyNextStepsBlock = /<div>\s*\{\{\s*confirmation\.next_steps\s*\}\}\s*<\/div>/gi;

const defaults: Template[] = [
  { id: "announcement", name: "Existing order announcement", subject: "News from {{store.name}}",
    body: "<p>Hi {{customer.first_name}},</p><p>Thank you for shopping with us! Reply to hear about our latest arrivals.</p><p>{{store.name}}</p>" },
  { id: "restock", name: "Bring It Back", subject: "{{product.name}} is back in stock",
    body: "<p>{{customer.greeting}}</p><p>You asked us to let you know when <strong>{{product.name}}</strong> was available again. It's back in stock!</p><p>Reply if you have any questions.</p><p>{{store.name}}</p>" },
  {
    id: "order_confirmation",
    name: "Order Confirmation",
    subject: "Order #{{order.number}} confirmed",
    body: confirmationLayout(`${confirmationHeadingsHtml}
<p>Hi {{customer.first_name}},</p>
<p>Thank you for choosing <strong>Utsav Vibe</strong>! Your order has been successfully confirmed.</p>

<h2 style="font-size:16px;margin:28px 0 8px">What happens next?</h2>
${confirmationStepsHtml}

<h2 style="font-size:16px;margin:28px 0 8px">Stay Updated</h2>
<p>Follow us on Instagram for the latest announcements, pickup schedules, warehouse updates, and festive offers:</p>
<p><strong>Instagram:</strong> <a href="https://www.instagram.com/theutsavvibe/" style="color:#b64900">https://www.instagram.com/theutsavvibe/</a></p>
<p>We'll share important updates there as well, so you'll stay informed even if you happen to miss our email notification.</p>`),
  },
  { id: "order_reminder", name: "Order Reminder", subject: "A reminder about order #{{order.number}}", body: greeting + "Here's a reminder about your order with {{store.name}}. Reply to this email if you have any questions." },
  { id: "partial_payment_confirmation", name: "Partial Payment Confirmation", subject: "Payment received for order #{{order.number}}", body: greeting + "Thank you for your payment. The order summary below shows how much you?ve paid so far and the remaining balance." },
  { id: "payment_reminder", name: "Payment Reminder", subject: "Payment reminder for order #{{order.number}}", body: greeting + "This is a reminder about payment for your order. If you need help paying, reply to this email.\n\n{{payment.link}}" },
  { id: "pickup_ready", name: "Ready for Pickup", subject: "Order #{{order.number}} is ready for pickup", body: greeting + "Your order is packed and ready. Please bring this email or your order number when you come.\n\n{{pickup.address}}" },
  { id: pickupInvitationTemplate, name: "Book a Pickup Appointment", subject: "Book a pickup time for order #{{order.number}}", body: greeting + "Choose an available date and time to collect your order. Review your contact details, then confirm your appointment." },
  { id: pickupConfirmationTemplate, name: "Pickup Appointment Confirmed", subject: "Pickup appointment confirmed for order #{{order.number}}", body: greeting + "Your pickup appointment is confirmed. Please bring your order number when you collect your items.\n\n{{pickup.date}}\n{{pickup.time}}\n{{pickup.address}}" },
  { id: "pickup_reminder", name: "Pickup Reminder", subject: "Pickup reminder for order #{{order.number}}", body: greeting + "Your order is waiting for collection. Please bring your order number when you come.\n\n{{pickup.address}}" },
  { id: "order_shipped", name: "Order Shipped", subject: "Order #{{order.number}} has shipped", body: greeting + "Your order is on its way.\n\n{{shipping.tracking}}" },
  { id: "order_delivered", name: "Order Delivered", subject: "Order #{{order.number}} has been delivered", body: greeting + "Your order has been delivered. Please reply if there is anything we can help with." },
  { id: "invoice", name: "Invoice", subject: "Invoice {{invoice.number}} from {{store.name}}", body: greeting + "Your invoice is attached as a PDF for your records." },
  { id: "order_cancellation", name: "Order Cancellation", subject: "Order #{{order.number}} has been cancelled", body: greeting + "Your order has been cancelled. Please reply if you have any questions." },
  { id: "refund_confirmation", name: "Refund Confirmation", subject: "Refund confirmation for order #{{order.number}}", body: greeting + "We've issued a refund for your order. The total refunded so far is {{refund.total}}." },
  { id: "refund_update", name: "Refund Update", subject: "Refund update for order #{{order.number}}", body: greeting + "Here's an update on your order. The total refunded so far is {{refund.total}}. Reply for more details." },
  { id: "payment_link", name: "Payment Link", subject: "Complete your payment for order #{{order.number}}", body: greeting + "Your order is ready for payment. Use the secure link below to pay. This link expires in 24 hours.\n\n{{payment.link}}" },
];
const builtIns = new Map(defaults.map((template) => [template.id, template]));
export const isBuiltInTemplate = (id: string) => builtIns.has(id);

function exposeConfirmationCopy<T extends Template>(template: T): T {
  if (template.id !== "order_confirmation" || /\bdata-email-layout\s*=\s*["']order-confirmation-v2["']/i.test(template.body)) return template;
  const previousLayout = /\bdata-email-layout\s*=\s*["']order-confirmation["']/i;
  if (previousLayout.test(template.body)) {
    return {
      ...template,
      body: `${template.body.replace(previousLayout, 'data-email-layout="order-confirmation-v2"')}\n\n${confirmationFooter}`,
    };
  }
  // Place saved copy in the editable layout so existing template wording survives the upgrade.
  const message = isEmailHtml(template.body) ? template.body : renderConfirmationCopy(template.body, "{{confirmation.heading}}");
  const body = message
    .replace(/<h1( [^<>]*)?>\s*\{\{\s*confirmation\.heading\s*\}\}\s*<\/h1>/gi, (_block, attrs = "") =>
      Object.entries(confirmationHeading).map(([section, copy]) =>
        `<h1${attrs} data-order-section="${section}">${copy}</h1>`).join("\n"))
    .replace(legacyNextStepsBlock, () => confirmationStepsHtml);
  return { ...template, body: confirmationLayout(body) };
}

export async function listOrderEmailTemplates() {
  const rows = await prisma.orderEmailTemplate.findMany({ orderBy: { name: "asc" } });
  const saved = new Map(rows.map((row) => [row.id, row]));
  return [
    ...defaults.map((template) => ({ ...exposeConfirmationCopy(saved.get(template.id) ?? template), builtIn: true, modified: saved.has(template.id) })),
    ...rows.filter(({ id }) => !builtIns.has(id)).map((template) => ({ ...template, builtIn: false, modified: true })),
  ];
}

export async function getOrderEmailTemplate(id: string) {
  const template = await prisma.orderEmailTemplate.findUnique({ where: { id } }) ?? builtIns.get(id);
  return template ? exposeConfirmationCopy(template) : null;
}

export const templateFields = [
  "customer.name", "customer.first_name", "customer.email", "customer.phone", "store.name", "store.instagram", "store.link",
  "order.number", "order.date", "order.status", "order.total", "order.currency", "order.products", "order.link",
  "payment.status", "payment.link", "shipping.address", "shipping.carrier", "shipping.tracking_number",
  "shipping.tracking_url", "shipping.tracking", "pickup.address", "pickup.booking_link", "pickup.date", "pickup.time", "invoice.number", "refund.total",
] as const;

export const confirmationBlockFields = ["store.logo", "order.summary", "customer.details", "payment.details"] as const;
const legacyConfirmationFields = ["confirmation.heading", "confirmation.next_steps"] as const;
type TemplateField = (typeof templateFields | typeof legacyConfirmationFields)[number];
const supportedFields = new Set<string>([...templateFields, ...legacyConfirmationFields, ...confirmationBlockFields]);
const placeholder = /\{\{\s*([\w.]+)\s*\}\}/g;
export function invalidTemplateField(source: string) {
  return Array.from(source.matchAll(placeholder)).map((match) => match[1]).find((key) => !supportedFields.has(key));
}

function renderEmail(order: TemplateOrder, template: Template, { place, paymentLink, orderLink, storeLink, preview, pickup, thumbnails = [] }: {
  place: Place | null; paymentLink: string; orderLink: string; storeLink: string; preview: boolean;
  pickup?: PickupEmailDetails;
  thumbnails?: Awaited<ReturnType<typeof loadConfirmationImages>>;
}) {
  const fmt = (minor: number) => new Intl.NumberFormat("en", { style: "currency", currency: order.currency }).format(minor / 100);
  const customer = pickup?.contact ?? order.customer;
  const name = customer?.name || order.shippingName || "there";
  const tracking = [order.carrier, order.trackingNumber, order.trackingUrl].filter(Boolean).join("\n");
  const tags = parseJson<unknown>(order.tags, []);
  const preBooking = Array.isArray(tags) && tags.some((tag) => typeof tag === "string" && /^pre[ -]?book(?:ing|ed)?$/i.test(tag.trim()));
  const headingSection = preBooking ? "pre-booking" : "standard";
  const stepsSection = order.status !== "open" ? "order-status" : preBooking ? "pickup-pending" : "order-pending";
  const heading = confirmationHeading[headingSection];
  const nextSteps = confirmationSteps[stepsSection];
  const values: Record<TemplateField, string> = {
    "customer.name": name,
    "customer.first_name": name.trim().split(/\s+/)[0] || "there",
    "customer.email": customer?.email ?? "",
    "customer.phone": customer?.phone ?? "",
    "store.name": storeName(),
    "store.instagram": storeInstagram,
    "store.link": storeLink,
    "confirmation.heading": heading,
    "confirmation.next_steps": nextSteps,
    "order.number": String(order.number),
    "order.date": order.createdAt.toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" }),
    "order.status": order.status,
    "order.total": fmt(order.total),
    "order.currency": order.currency,
    "order.products": order.items.map((item) => `${item.quantity} × ${item.title}`).join("\n"),
    "order.link": orderLink,
    "payment.status": order.paymentStatus === "pending" && order.manualPaidAmount > 0 ? "partially paid" : order.paymentStatus.replace(/_/g, " "),
    "payment.link": paymentLink,
    "shipping.address": addressLines(order).join("\n"),
    "shipping.carrier": order.carrier ?? "",
    "shipping.tracking_number": order.trackingNumber ?? "",
    "shipping.tracking_url": order.trackingUrl ?? "",
    "shipping.tracking": tracking,
    "pickup.address": pickup?.address ?? (place ? [place.name, ...place.lines].join("\n") : ""),
    "pickup.booking_link": pickup?.bookingLink ?? "",
    "pickup.date": pickup?.date ?? "",
    "pickup.time": pickup?.time ?? "",
    "invoice.number": invoiceNumber(order),
    "refund.total": fmt(order.refundedAmount),
  };
  const merge = (input: string, encode: (value: string) => string = (value) => value) =>
    input.replace(placeholder, (token, key: string) => Object.hasOwn(values, key) ? encode(values[key as keyof typeof values]) : token);
  const subject = mailSubject(merge(template.subject)) || `${template.name} for order #${order.number}`;
  if (template.id === "order_confirmation") {
    const content = confirmationContent(order, {
      phone: order.customer?.phone ?? null, paymentStatus: order.paymentStatus, paymentMethod: order.paymentMethod,
      formattedTotal: fmt(order.total), funded: partialPayment(order) ? fmt(order.manualPaidAmount) : null,
      outstanding: fmt(Math.max(0, order.total - order.manualPaidAmount)),
      orderStatus: order.status, pickup: Array.isArray(tags) && tags.some((tag) => typeof tag === "string" && tag.trim().toLowerCase() === "pickup"), thumbnails, preview,
    });
    const sections: string[] = [headingSection, stepsSection];
    if (/^https?:\/\//i.test(orderLink)) sections.push("order-link");
    if (/^https?:\/\//i.test(storeLink)) sections.push("store-link");
    const body = exposeConfirmationCopy(template).body.replace(placeholder, (token, key: string) => {
      if (Object.hasOwn(content.blocks, key)) return content.blocks[key as keyof typeof content.blocks];
      return Object.hasOwn(values, key) ? esc(values[key as TemplateField]) : token;
    });
    const message = renderEmailHtml(body, sections, content.sources);
    return {
      subject, ...wrapConfirmationEmail(subject, message), attachment: null,
      inlineAttachments: content.attachments.filter(({ cid }) => message.html.includes(`src="cid:${cid}"`)),
    };
  }
  const formatted = isEmailHtml(template.body)
    ? renderEmailHtml(merge(template.body.replace(legacyNextStepsBlock, () => renderConfirmationCopy(nextSteps)), esc))
    : null;
  const message = formatted?.text ?? merge(template.body).trim();
  const address = addressLines(order).join("\n");
  const details = `Order #${order.number} · ${values["order.date"]}`;
  const bookingLabel = template.id === pickupConfirmationTemplate ? "View your pickup appointment" : "Book your pickup";
  const action = pickup?.bookingLink ? { label: bookingLabel, url: pickup.bookingLink }
    : template.id === "payment_link" || template.id === "payment_reminder"
    ? { label: "Pay securely", url: paymentLink }
    : template.id === "order_shipped" && order.trackingUrl
      ? { label: "Track your order", url: order.trackingUrl }
      : { label: "View your order", url: orderLink };
  const attachment = template.id === "invoice" ? `Invoice-${invoiceNumber(order)}.pdf` : null;
  const html = layout({
    preheader: subject,
    heading: subject,
    intro: formatted?.html ?? esc(message).replace(/\r?\n/g, "<br>"),
    body: `<p style="margin-top:20px"><b>${esc(details)}</b></p>` + summary(order)
      + (address ? `<p><b>Shipping to</b><br>${esc(address).replace(/\n/g, "<br>")}</p>` : ""),
    cta: action && /^https?:\/\//i.test(action.url) ? action : undefined,
  });
  const text = [message, details, textSummary(order), pickup?.bookingLink && (bookingLabel + ": " + pickup.bookingLink), orderLink && `View your order: ${orderLink}`, storeName()].filter(Boolean).join("\n\n");
  return { subject, html, text, attachment, inlineAttachments: [] };
}

export async function renderOrderEmail(order: OrderForEmail, template: Template, preview = false, pickup?: PickupEmailDetails) {
  const keys = Array.from((template.subject + "\n" + template.body).matchAll(placeholder), (match) => match[1]);
  const place = template.id === "invoice" || keys.includes("pickup.address") ? await pickupPlace(order) : null;
  const paymentLink = order.paymentLinkUrl || (preview && template.id === "payment_link" ? "https://checkout.stripe.com/c/pay/example" : "");
  const site = process.env.STOREFRONT_URL?.replace(/\/$/, "");
  const orderLink = site ? `${site}/${order.market.code.toLowerCase()}/order/${order.number}` : "";
  const { inlineAttachments, ...email } = renderEmail(order, template, {
    place, paymentLink, orderLink, storeLink: site ? `${site}/${order.market.code.toLowerCase()}` : "", preview,
    pickup: preview ? samplePickupEmail(template, pickup) : pickup,
    thumbnails: template.id === "order_confirmation" ? await loadConfirmationImages(order.items) : undefined,
  });
  const attachments = preview ? [] : email.attachment
    ? [{ filename: email.attachment, content: await invoicePdf(order, place), contentType: "application/pdf" }]
    : inlineAttachments;
  const products = order.items.map(({ title, quantity, unitPrice }) => ({ title, quantity, unitPrice, currency: order.currency }));
  return { ...email, attachments, products };
}

function samplePickupEmail(template: Template, pickup?: PickupEmailDetails): PickupEmailDetails | undefined {
  const bookingLink = "https://example.test/ca/book-appointment#example";
  if (template.id === pickupConfirmationTemplate) return { date: "Saturday, December 19, 2026", time: "10:00–10:15 a.m. EST", bookingLink };
  if (usesPickupBookingLink(template)) return { ...pickup, bookingLink };
}

export function renderTemplatePreview(template: Template) {
  const customer = { name: "Avery Patel", email: "avery@example.test", phone: "+1 416 555 0142" };
  const partial = template.id === "partial_payment_confirmation";
  const pendingPayment = partial || template.id === "payment_link" || template.id === "payment_reminder";
  const refund = template.id === "refund_confirmation" || template.id === "refund_update";
  const order: TemplateOrder = {
    number: 1001,
    createdAt: new Date("2026-06-15T12:00:00Z"),
    customer,
    currency: "CAD",
    subtotal: 5500,
    discount: 0,
    discountNote: null,
    tax: 715,
    shipping: 500,
    total: 6715,
    shippingName: customer.name,
    shippingAddress: JSON.stringify({ line1: "100 Example St", city: "Toronto", region: "ON", postcode: "M5V 1A1", country: "CA" }),
    market: { name: "Canada", taxInclusive: false, regions: [{ code: "ON", name: "Ontario" }] },
    items: [{ title: "Decorative Diya Set", quantity: 2, unitPrice: 1800 }, { title: "Festival Gift Box", quantity: 1, unitPrice: 1900 }],
    status: template.id === "order_cancellation" ? "cancelled" : ["order_shipped", "order_delivered"].includes(template.id) ? "fulfilled" : "open",
    paymentStatus: pendingPayment ? "pending" : refund ? "partially_refunded" : "paid",
    paymentMethod: partial ? "cash" : "stripe",
    manualPaidAmount: partial ? 2000 : 0,
    tags: template.id === "order_confirmation" ? '["pre-booking"]' : "[]",
    carrier: "Example Courier",
    trackingNumber: "DEMO123456",
    trackingUrl: "https://example.test/track/DEMO123456",
    refundedAmount: refund ? 2000 : 0,
  };
  const { subject, html, attachment } = renderEmail(order, template, {
    place: { name: "Sample pickup location", lines: ["200 Example St", "Toronto, ON"], oneLine: "200 Example St, Toronto, ON" },
    paymentLink: "https://example.test/pay/1001",
    orderLink: "https://example.test/orders/1001",
    storeLink: "https://example.test",
    preview: true,
    pickup: samplePickupEmail(template),
  });
  return { to: customer.email, subject, html, attachment };
}
