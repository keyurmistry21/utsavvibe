"use client";

import { useState } from "react";
import { api, type Order } from "@/lib/api";
import { orderWhatsAppContact, orderWhatsAppMessage, orderWhatsAppUrl } from "@/lib/orderWhatsApp";
import { usesWhatsAppPickupLink, type WhatsAppTemplate } from "../../../../shared/whatsappTemplates";
import { useApi } from "./hooks";
import { Select } from "../Select";
import { Modal } from "./Modal";
import { WhatsAppMessagePreview } from "./WhatsAppMessagePreview";

export function OrderWhatsAppDialog({ orders, onClose }: { orders: Order[]; onClose: () => void }) {
  const { data: templates, error } = useApi<WhatsAppTemplate[]>("/orders/whatsapp-templates");
  const [type, setType] = useState("order");
  const template = templates?.find(({ id }) => id === type);
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [phoneOverrides, setPhoneOverrides] = useState<Record<string, string>>({});
  const [bookingLinks, setBookingLinks] = useState<Record<string, string>>({});
  const [linkErrors, setLinkErrors] = useState<Record<string, string>>({});
  const [preparing, setPreparing] = useState<Set<string>>(new Set());
  const needsBookingLink = !!template && usesWhatsAppPickupLink(template);

  async function openPickupChat(order: Order, number: string) {
    const id = order.id;
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    setPreparing((current) => new Set([...current, id]));
    setLinkErrors((current) => ({ ...current, [id]: "" }));
    try {
      const { url } = await api<{ url: string }>("/orders/" + id + "/pickup-link", {
        method: "POST", json: { absolute: true }, toast: false,
      });
      const { text } = orderWhatsAppMessage(order, template, url);
      if (!url || !text) throw new Error("Could not prepare this pickup message.");
      setBookingLinks((current) => ({ ...current, [id]: url }));
      if (tab && !tab.closed) {
        const href = orderWhatsAppUrl(number, text);
        tab.location.replace(href);
        setOpened((current) => new Set([...current, href]));
      }
    } catch (error) {
      tab?.close();
      setLinkErrors((current) => ({ ...current, [id]: (error as Error).message }));
    } finally {
      setPreparing((current) => new Set([...current].filter((orderId) => orderId !== id)));
    }
  }

  const recipients = orders.map((order) => {
    const override = phoneOverrides[order.id];
    const contact = orderWhatsAppContact(order, override);
    const message = orderWhatsAppMessage(order, template, bookingLinks[order.id]);
    return { order, ...contact, text: message.text, issue: contact.issue ?? message.issue, editingNumber: override !== undefined || !contact.number };
  });

  return <Modal
    title={orders.length === 1 ? `WhatsApp message for order #${orders[0].number}` : "WhatsApp messages"}
    onClose={onClose} wide closeDisabled={preparing.size > 0}
    footer={<button className="primary" disabled={preparing.size > 0} onClick={onClose}>Done</button>}
  >
    <div className="field">
      <label htmlFor="order-whatsapp-type">Message template</label>
      <Select id="order-whatsapp-type" value={type} disabled={!templates || preparing.size > 0} fallbackLabel="Loading templates..." onChange={(event) => {
        setType(event.target.value);
        setOpened(new Set());
      }}>
        {templates?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </Select>
    </div>
    {error && <div className="error" role="alert">{error}</div>}
    <p>Open each chat and press <b>Send</b> in WhatsApp. Contact customers who agreed to receive WhatsApp updates.</p>
    <ul className="order-whatsapp-recipients">
      {recipients.map(({ order, savedPhone, number, text, issue, editingNumber }) => {
        const waiting = preparing.has(order.id);
        const ready = !needsBookingLink || !!bookingLinks[order.id];
        const href = ready && number && text && !issue ? orderWhatsAppUrl(number, text) : null;
        return <li key={order.id}>
          <div className="order-whatsapp-recipient">
            <div>
              <b>#{order.number} · {order.customer?.name || order.shippingName || "Customer"}</b>
              {!editingNumber && number && <div className="muted">
                +{number}{" "}
                <button type="button" className="link" disabled={waiting} onClick={() => setPhoneOverrides((current) => ({ ...current, [order.id]: `+${number}` }))}>Edit number</button>
              </div>}
            </div>
            {href && <a className="btn-link" href={href} target="_blank" rel="noopener noreferrer"
              aria-label={`Open WhatsApp for order #${order.number}`}
              onClick={() => setOpened((current) => new Set([...current, href]))}>
              {opened.has(href) ? "Open chat again" : "Open WhatsApp"}
            </a>}
            {!ready && number && !issue && <button type="button" disabled={waiting}
              aria-label={"Open WhatsApp for order #" + order.number} onClick={() => void openPickupChat(order, number)}>
              {waiting ? "Preparing link…" : "Open WhatsApp"}
            </button>}
            {issue && <span className="muted">{issue}</span>}
          </div>
          {linkErrors[order.id] && needsBookingLink && <p className="error" role="alert">{linkErrors[order.id]}</p>}
          {editingNumber && <div className="field order-whatsapp-number">
            <label htmlFor={`whatsapp-number-${order.id}`}>WhatsApp number for this reminder</label>
            <input id={`whatsapp-number-${order.id}`} type="tel" inputMode="tel" placeholder="+91 98765 43210"
              disabled={waiting} value={phoneOverrides[order.id] ?? savedPhone}
              onChange={(event) => setPhoneOverrides((current) => ({ ...current, [order.id]: event.target.value }))} />
            <div className="muted">{number ? `Chat opens for +${number}. ` : ""}This number is for this reminder only.</div>
          </div>}
          {text && <details open={orders.length === 1}>
            <summary>Preview message</summary>
            <WhatsAppMessagePreview text={text} />
          </details>}
        </li>;
      })}
    </ul>
  </Modal>;
}
