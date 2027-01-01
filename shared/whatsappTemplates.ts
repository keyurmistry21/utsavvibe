import { ElementType, parseDocument } from "htmlparser2";

export const announcementFields = ["customer.first_name", "customer.name", "order.number", "store.name"] as const;
export const restockFields = ["customer.greeting", "customer.first_name", "customer.name", "customer.email", "customer.phone", "product.name", "pickup.location", "store.name", "market"] as const;

export const whatsappTemplateFields = [
  "customer.greeting", "customer.first_name", "customer.name", "order.number", "pickup.location", "pickup.at_location", "pickup.booking_link", "store.name",
] as const;

type Field = (typeof whatsappTemplateFields)[number];
export type WhatsAppTemplateValues = Record<Field, string> & Partial<Record<typeof restockFields[number], string>>;
export type WhatsAppTemplate = { id: string; name: string; body: string; builtIn: boolean; modified: boolean };

export const pickupAppointmentWhatsAppTemplate = "pickup-appointment";
export const usesWhatsAppPickupLink = (template: Pick<WhatsAppTemplate, "id" | "body">) =>
  template.id === pickupAppointmentWhatsAppTemplate || /{{\s*pickup\.booking_link\s*}}/.test(template.body);

const signOff = "\n\n{{store.name}}";
export const defaultWhatsAppTemplates: WhatsAppTemplate[] = [
  { id: "announcement", name: "Existing order announcement", builtIn: true, modified: false,
    body: "Hi {{customer.first_name}}, thank you for shopping with us! Reply to hear about our latest arrivals." + signOff },
  { id: "restock", name: "Bring It Back", builtIn: true, modified: false,
    body: "{{customer.greeting}} {{product.name}} is back in stock! Reply if you have any questions." + signOff },
  { id: "order", name: "Order reminder", builtIn: true, modified: false,
    body: "{{customer.greeting}} A quick reminder about your order #{{order.number}}. Please reply if you have any questions." + signOff },
  { id: "payment", name: "Payment reminder", builtIn: true, modified: false,
    body: "{{customer.greeting}} A quick reminder that payment is pending for your order #{{order.number}}. Reply if you need help completing it." + signOff },
  { id: "pickup", name: "Ready for pickup", builtIn: true, modified: false,
    body: "{{customer.greeting}} Your order #{{order.number}} is ready for pickup{{pickup.at_location}}. Please reply to confirm when you can collect it." + signOff },
  { id: pickupAppointmentWhatsAppTemplate, name: "Book a Pickup Appointment", builtIn: true, modified: false,
    body: "{{customer.greeting}} Choose a date and time to collect order #{{order.number}}. Review your contact details and confirm your pickup here:\n\n{{pickup.booking_link}}" + signOff },
];

const placeholder = /{{\s*([^{}]*?)\s*}}/g;

export function invalidWhatsAppPlaceholder(body: string, fields: readonly string[] = whatsappTemplateFields) {
  for (const [, key] of body.matchAll(placeholder)) {
    if (!fields.some((field) => field === key)) return key;
  }
  return null;
}

function fillPlaceholders(text: string, values: WhatsAppTemplateValues) {
  return text.replace(placeholder, (token, key: string) => Object.hasOwn(values, key) ? values[key as Field] : token);
}

export function whatsAppWebUrl(value: string) {
  const url = value.trim();
  if (!/^https?:\/\/[^\s\u0000-\u001f\u007f]+$/i.test(url)) return null;
  try {
    const parsed = new URL(url);
    return parsed.hostname && !parsed.username && !parsed.password ? parsed.href : null;
  } catch {
    return null;
  }
}

const htmlMarkup = /<(?:!--|!doctype|\/?(?:html|head|body|p|div|span|br|hr|strong|b|em|i|a|h[1-6]|ul|ol|li|blockquote|script|style|iframe|object|svg|textarea|template))(?=[\s/>-])/i;
const hiddenTags = new Set(["head", "script", "style", "iframe", "object", "svg", "textarea", "template"]);
const blocks = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "blockquote"]);
type HtmlNode = ReturnType<typeof parseDocument>["children"][number];

function wrapFormattedText(text: string, marker: string) {
  return text.replace(/[^\n]+/g, (line) => {
    const word = line.trim();
    return word ? line.replace(word, () => marker + word + marker) : line;
  });
}

function htmlToWhatsApp(node: HtmlNode, values: WhatsAppTemplateValues): string {
  if (node.type === ElementType.Text) return fillPlaceholders(node.data.replace(/[\t\r\n\f ]+/g, " "), values);
  if (node.type !== ElementType.Tag || hiddenTags.has(node.name)) return "";
  if (node.name === "br" || node.name === "hr") return "\n";
  let text = node.children.map((child) => htmlToWhatsApp(child, values)).join("");
  if (node.name === "a") {
    const url = whatsAppWebUrl(fillPlaceholders(node.attribs.href ?? "", values));
    const label = text.trim();
    if (url && label !== url) text = label ? text.replace(label, () => `${label} (${url})`) : url;
  }
  const style = node.attribs.style ?? "";
  if (node.name === "i" || node.name === "em" || /(?:^|;)\s*font-style\s*:\s*(?:italic|oblique)\s*(?:;|$)/i.test(style)) {
    text = wrapFormattedText(text, "_");
  }
  if (node.name === "b" || node.name === "strong" || /(?:^|;)\s*font-weight\s*:\s*(?:bold|[6-9]00)\s*(?:;|$)/i.test(style)) {
    text = wrapFormattedText(text, "*");
  }
  if (node.name === "li") return `\n- ${text.trim()}\n`;
  return blocks.has(node.name) ? `\n\n${text}\n\n` : text;
}

export function renderWhatsAppMessage(template: Pick<WhatsAppTemplate, "id" | "body">, values: WhatsAppTemplateValues) {
  const text = renderWhatsAppTemplate(template.body, values);
  const link = values["pickup.booking_link"];
  return link && usesWhatsAppPickupLink(template) && !text.includes(link) ? [text, link].filter(Boolean).join("\n\n") : text;
}

export function renderWhatsAppTemplate(body: string, values: WhatsAppTemplateValues) {
  if (!htmlMarkup.test(body)) return fillPlaceholders(body, values);
  return parseDocument(body).children.map((node) => htmlToWhatsApp(node, values)).join("")
    .replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
