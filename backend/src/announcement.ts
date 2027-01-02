import { notificationEmail } from "./restockNotifications.js";
import { storeName } from "./mail.js";

export function announcementValues(row: { name: string; number: string }) {
  return {
    "customer.name": row.name || "there",
    "customer.first_name": row.name.trim().split(/\s+/)[0] || "there",
    "order.number": row.number,
    "store.name": storeName(),
  };
}

export function announcementEmail(template: { subject: string; body: string }, row: Parameters<typeof announcementValues>[0]) {
  return notificationEmail(template, announcementValues(row));
}
