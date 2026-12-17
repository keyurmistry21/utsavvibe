import type { Order } from "./api";
import { brand } from "./brand";

import { renderWhatsAppMessage, usesWhatsAppPickupLink, type WhatsAppTemplate } from "../../../shared/whatsappTemplates";

export function internationalNumber(value: string, country?: string) {
  const input = value.trim().replace(/^(\+44|0044)[\s.-]*\(0\)/, "$1");
  if (!/^\+?[\d().\s-]+$/.test(input)) return null;
  const digits = input.replace(/\D/g, "");
  if (input.startsWith("+") || digits.startsWith("00")) {
    const international = input.startsWith("+") ? digits : digits.slice(2);
    if (international.startsWith("1")) return /^1[2-9]\d{9}$/.test(international) ? international : null;
    if (international.startsWith("91")) {
      const mobile = /^910?([6-9]\d{9})$/.exec(international)?.[1];
      return mobile ? `91${mobile}` : null;
    }
    return /^[1-9]\d{7,14}$/.test(international) ? international : null;
  }
  if (country === "CA" || country === "US") {
    if (/^[2-9]\d{9}$/.test(digits)) return `1${digits}`;
    if (/^1[2-9]\d{9}$/.test(digits)) return digits;
  }
  if (country === "GB" || country === "UK") {
    if (/^0[1-9]\d{9}$/.test(digits)) return `44${digits.slice(1)}`;
    if (/^44[1-9]\d{9}$/.test(digits)) return digits;
  }
  if (country === "IN") {
    const mobile = /^(?:91|0)?([6-9]\d{9})$/.exec(digits)?.[1];
    return mobile ? `91${mobile}` : null;
  }
  return null;
}

export function orderWhatsAppContact(order: Order, override?: string) {
  const customerPhone = order.customer?.phone?.trim();
  const savedPhone = customerPhone || order.shippingAddress?.phone?.trim() || "";
  const phone = override?.trim() ?? savedPhone;
  if (!phone) return { savedPhone, number: null, issue: override === undefined ? "No customer phone number" : "Enter a WhatsApp number" };

  // A customer's own number can be used for orders in different markets. Use the
  // order's country only to interpret a local-format number, and show the
  // resulting international number for review before opening the chat.
  const marketCountries = order.market.countries;
  const country = order.shippingAddress?.country || (marketCountries.length === 1 ? marketCountries[0] : undefined);
  const number = internationalNumber(phone, override === undefined ? country?.toUpperCase() : undefined);
  return { savedPhone, number, issue: number ? null : "Enter a valid WhatsApp number with its country code" };
}

export function orderWhatsAppMessage(order: Order, template: WhatsAppTemplate | undefined, pickupLink = "[Private pickup booking link]") {
  if (!template) return { text: null, issue: null };
  if (template.id === "payment" && (order.paymentStatus !== "pending" || order.status === "cancelled")) {
    return { text: null, issue: "This order is not awaiting payment" };
  }
  if (template.id === "pickup" && (order.status !== "open" || !order.pickupReadyAt)) {
    return { text: null, issue: "Mark this order ready for pickup first" };
  }
  if (usesWhatsAppPickupLink(template) && (order.status !== "open" || order.archivedAt || order.shippedAt || !order.items.some((item) => item.physical))) {
    return { text: null, issue: "Pickup booking requires an open order with physical items" };
  }
  const name = (order.customer?.name || order.shippingName).trim();
  const firstName = name.split(/\s+/)[0];
  const text = renderWhatsAppMessage(template, {
    "customer.greeting": firstName ? `Hi ${firstName},` : "Hi,",
    "customer.first_name": firstName || "there",
    "customer.name": name || "there",
    "order.number": String(order.number),
    "pickup.location": order.locationName ?? "",
    "pickup.at_location": order.locationName ? ` at ${order.locationName}` : "",
    "pickup.booking_link": pickupLink,
    "store.name": brand.name,
  });
  return { text, issue: null };
}

export const orderWhatsAppUrl = (number: string, text: string) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
