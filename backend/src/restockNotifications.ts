import { esc, layout } from "./emails.js";
import { mailSubject, storeName } from "./mail.js";
import { isEmailHtml, renderEmailHtml } from "./emailTemplateHtml.js";
import { restockFields } from "../../shared/whatsappTemplates.js";

export function restockValues(row: { productName: string; email: string; phone: string; market: string; locationName: string | null }, name = "") {
  const first = name.trim().split(/\s+/)[0] || "there";
  return {
    "customer.greeting": "Hi " + first + ",", "customer.first_name": first,
    "customer.name": name.trim() || "there", "customer.email": row.email, "customer.phone": row.phone,
    "product.name": row.productName, "pickup.location": row.locationName || "",
    "store.name": storeName(), market: row.market,
  } satisfies Record<typeof restockFields[number], string>;
}

export const restockEmail = notificationEmail;
export function notificationEmail(template: { body: string; subject: string }, values: Record<string,string>) {
  const merge = (source: string, html = false) => source.replace(/{{\s*([\w.]+)\s*}}/g, (token, key: string) => {
    if (!Object.hasOwn(values, key)) return token;
    const value = values[key as keyof typeof values];
    return html ? esc(value) : value;
  });
  const subject = mailSubject(merge(template.subject));
  const formatted = isEmailHtml(template.body) ? renderEmailHtml(merge(template.body, true)) : null;
  const text = formatted?.text ?? merge(template.body);
  const body = formatted?.html ?? esc(text).replace(/\n/g, "<br>");
  return { subject, text, html: layout({ preheader: subject, heading: subject, intro: "", body }) };
}
