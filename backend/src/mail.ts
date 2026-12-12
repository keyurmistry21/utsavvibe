import nodemailer, { type Transporter } from "nodemailer";
import { readFile } from "node:fs/promises";
import { prisma } from "./db.js";

let transporter: Transporter | null = null;

export const mailConfigured = () => !!process.env.SMTP_HOST;
export const storeName = () => process.env.STORE_NAME || "UtsavVibe";
export const mailSubject = (subject: string) => subject.replace(/[\r\n]+/g, " ").trim().slice(0, 200);

function transport(): Transporter {
  return (transporter ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  }));
}

type Attachment = { filename: string; content?: Buffer; path?: string; cid?: string; contentType?: string };
export type StoredAttachment = { filename: string; content: string; cid?: string; contentType?: string };
export type EmailProduct = { title: string; quantity: number; unitPrice: number; currency: string };
export type SendResult = { status: "sent" | "failed" | "skipped"; error?: string };
type Mail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  kind: string;
  replyTo?: string;
  orderId?: string;
  templateName?: string;
  products?: EmailProduct[];
  sendKey?: string;
  headers?: Record<string, string>;
  attachments?: Attachment[];
};
type OnceResult = SendResult | { status: "already_sent" };
export function sendMail(m: Mail & { sendKey: string }): Promise<OnceResult>;
export function sendMail(m: Mail & { sendKey?: undefined }): Promise<SendResult>;
export function sendMail(m: Mail): Promise<OnceResult>;

export async function sendMail(m: Mail): Promise<OnceResult> {
  const subject = mailSubject(m.subject);
  let logId: string | undefined;
  let status: SendResult["status"] = "failed";
  let error: string | undefined;
  try {
    let attachments = m.attachments;
    if (m.orderId) {
      const products = m.products ?? await prisma.orderItem.findMany({
        where: { orderId: m.orderId },
        select: { title: true, quantity: true, unitPrice: true, order: { select: { currency: true } } },
      }).then((items) => items.map(({ order, ...item }) => ({ ...item, currency: order.currency })));
      const resolved = await Promise.all((attachments ?? []).map(async ({ path, ...attachment }) => ({
        ...attachment,
        content: attachment.content ?? (path ? await readFile(path) : Buffer.alloc(0)),
      })));
      attachments = resolved;
      const snapshots = resolved.map(({ content, ...attachment }) => ({ ...attachment, content: content.toString("base64") }));
      // Persist the envelope and rendered content before SMTP so an accepted order email always has a history entry.
      const log = await prisma.emailLog.create({ data: {
        orderId: m.orderId, kind: m.kind, toEmail: m.to, subject,
        templateName: m.templateName, htmlBody: m.html, textBody: m.text,
        products, attachments: snapshots, status: "pending", sendKey: m.sendKey,
      } });
      logId = log.id;
    }
    if (!mailConfigured() || !m.to) {
      status = "skipped";
      error = !m.to ? "This order has no customer email" : "Email is not configured (set SMTP_HOST in backend/.env)";
    } else {
      const info = await transport().sendMail({
        from: process.env.MAIL_FROM || `${storeName()} <no-reply@localhost>`,
        replyTo: m.replyTo || process.env.MAIL_REPLY_TO || undefined,
        to: m.orderId ? { name: "", address: m.to } : m.to,
        subject,
        html: m.html,
        text: m.text,
        headers: m.headers,
        attachments,
      });
      if (m.orderId && !info.accepted?.length) throw new Error("The mail server did not accept the recipient");
      status = "sent";
    }
  } catch (e) {
    if (m.sendKey && !logId && (e as { code?: string }).code === "P2002") return { status: "already_sent" };
    error = (e as Error).message;
    console.error("mail failed:", error);
  }

  try {
    const outcome = { status, error: error?.slice(0, 1000) ?? null, sentAt: status === "sent" ? new Date() : null };
    if (logId) {
      await prisma.emailLog.update({ where: { id: logId }, data: { ...outcome, ...(status !== "sent" && { sendKey: null }) } });
    } else {
      await prisma.emailLog.create({ data: {
        ...outcome, orderId: m.orderId, kind: m.kind, toEmail: m.to, subject,
        ...(m.orderId && { htmlBody: m.html, textBody: m.text, products: m.products, templateName: m.templateName }),
      } });
    }
  } catch (e) {
    console.error("email history update failed:", (e as Error).message);
  }
  return { status, error };
}
