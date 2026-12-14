import { prisma } from "./db.js";
import { sendMail, type SendResult } from "./mail.js";
import { loadNoticeOrder } from "./notices.js";
import { getOrderEmailTemplate, renderOrderEmail, type OrderForEmail, type PickupEmailDetails } from "./orderEmailTemplates.js";

type Template = NonNullable<Awaited<ReturnType<typeof getOrderEmailTemplate>>>;
type OrderSendResult = SendResult | { status: "already_sent" | "no_email"; error?: string };

export async function sendOrderEmail(order: OrderForEmail, template: Template, force = false, pickup?: PickupEmailDetails): Promise<OrderSendResult> {
  const orderId = order.id;
  const kind = template.id;
  const to = pickup?.contact?.email ?? order.customer?.email ?? "";
  try {
    // Check legacy sends too. New first sends also reserve a unique key before contacting SMTP.
    if (to && !force && await prisma.emailLog.count({ where: { orderId, kind, status: { in: ["sent", "pending"] } } })) {
      return { status: "already_sent" };
    }
    const m = await renderOrderEmail(order, template, false, pickup);
    const result = await sendMail({ ...m, to, kind, orderId, templateName: template.name, sendKey: to && !force ? `${orderId}:${kind}` : undefined });
    return !to && result.status === "skipped" ? { status: "no_email" } : result;
  } catch (e) {
    const error = (e as Error).message;
    console.error("order email failed:", error);
    await prisma.emailLog.create({ data: {
      orderId, kind, toEmail: to, subject: template.name, templateName: template.name, status: "failed",
      error: error.slice(0, 1000),
      products: order.items.map(({ title, quantity, unitPrice }) => ({ title, quantity, unitPrice, currency: order.currency })),
    } }).catch((logError) => console.error("email history update failed:", logError.message));
    return { status: "failed", error };
  }
}

// Used by checkout, POS and payment webhooks as well as the admin resend action.
export async function sendOrderConfirmation(orderId: string, opts: { force?: boolean } = {}): Promise<OrderSendResult> {
  try {
    const order = await loadNoticeOrder(orderId);
    if (!order?.customer?.email) return { status: "no_email" };
    const template = (await getOrderEmailTemplate("order_confirmation"))!;
    return await sendOrderEmail(order, template, opts.force);
  } catch (e) {
    console.error("order confirmation failed:", (e as Error).message);
    return { status: "failed", error: (e as Error).message };
  }
}

export async function sendPaymentLinkEmail(orderId: string): Promise<OrderSendResult | { status: "no_link"; error?: string }> {
  const order = await loadNoticeOrder(orderId);
  if (!order?.customer?.email) return { status: "no_email" };
  if (!order.paymentLinkUrl) return { status: "no_link" };
  return sendOrderEmail(order, (await getOrderEmailTemplate("payment_link"))!, true);
}

export async function previewEmail(orderId: string, kind: "order_confirmation" | "payment_link") {
  const order = await loadNoticeOrder(orderId);
  return order ? renderOrderEmail(order, (await getOrderEmailTemplate(kind))!, true) : null;
}
