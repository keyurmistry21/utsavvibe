"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { announcementFields, restockFields, renderWhatsAppMessage, usesWhatsAppPickupLink, whatsappTemplateFields, type WhatsAppTemplate, type WhatsAppTemplateValues } from "../../../../shared/whatsappTemplates";
import { Modal } from "./Modal";
import { WhatsAppMessagePreview } from "./WhatsAppMessagePreview";
import { useApi } from "./hooks";

const path = "/settings/whatsapp-notification-templates";
const blank: WhatsAppTemplate = { id: "", name: "", body: "", builtIn: false, modified: false };
const sample: WhatsAppTemplateValues = {
  "customer.greeting": "Hi Avery,",
  "customer.first_name": "Avery",
  "customer.name": "Avery Patel",
  "product.name": "Silk scarf - Blue", "customer.email": "avery@example.test", "customer.phone": "+14165550142", market: "CA",
  "order.number": "1015",
  "pickup.location": "Etobicoke",
  "pickup.at_location": " at Etobicoke",
  "store.name": "Utsav Vibe",
  "pickup.booking_link": "https://example.test/ca/book-appointment#sample",
};

function WhatsAppTemplateEditor({ template, onClose, onSaved }: { template: WhatsAppTemplate; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(template.name);
  const [body, setBody] = useState(template.body);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dirty = name !== template.name || body !== template.body;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api(template.id ? `${path}/${template.id}` : path, {
        method: template.id ? "PUT" : "POST", json: { name, body }, toast: "WhatsApp template saved",
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return <Modal title={template.id ? "Edit WhatsApp template" : "Create WhatsApp template"} onClose={onClose} wide dirty={dirty} closeDisabled={busy}
    footer={<>
      <button disabled={busy} onClick={() => { if (!dirty || confirm("Discard your changes?")) onClose(); }}>Cancel</button>
      <button type="submit" form="whatsapp-template-editor" className="primary" disabled={busy || !dirty || !name.trim() || !body.trim()}>
        {busy ? "Saving..." : "Save template"}
      </button>
    </>}>
    <form id="whatsapp-template-editor" onSubmit={save} className="notification-template-form">
      {error && <div className="error" role="alert">{error}</div>}
      <label className="field">Name<input value={name} required maxLength={100} disabled={busy} onChange={(e) => setName(e.target.value)} /></label>
      <label className="field">Message (plain text or HTML)<textarea value={body} className="notification-message-source" rows={7}
        required maxLength={4096} disabled={busy} onChange={(e) => setBody(e.target.value)} /></label>
      <p className="muted">Use <code>{"<strong>bold</strong>"}</code>, <code>{"<em>italic</em>"}</code>, or <code>{'<a href="https://example.com">Link text</a>'}</code>. WhatsApp displays the link address in the message.</p>
      {usesWhatsAppPickupLink({ id: template.id, body }) && <p className="muted">Each WhatsApp pickup invitation includes the customer’s private booking link. Use <code>{"{{pickup.booking_link}}"}</code> to choose where it appears.</p>}
      <details className="notification-details">
        <summary>Available placeholders</summary>
        <div className="notification-fields">{(template.id === "announcement" ? announcementFields : template.id === "restock" ? restockFields : whatsappTemplateFields).map((field) => <code key={field}>{`{{${field}}}`}</code>)}</div>
      </details>
      {body.trim() && <details className="notification-details">
        <summary>Preview with sample details</summary>
        <WhatsAppMessagePreview text={renderWhatsAppMessage({ id: template.id, body }, sample)} />
      </details>}
    </form>
  </Modal>;
}

export function WhatsAppNotificationTemplates() {
  const { data, error, reload } = useApi<WhatsAppTemplate[]>(path);
  const [editing, setEditing] = useState<WhatsAppTemplate | null>(null);
  const [previewing, setPreviewing] = useState<WhatsAppTemplate | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const remove = async (template: WhatsAppTemplate) => {
    if (!confirm(template.builtIn ? `Restore the default for "${template.name}"?` : `Delete "${template.name}"?`)) return;
    setRemoveError("");
    setRemoving(true);
    try {
      await api(`${path}/${template.id}`, { method: "DELETE", toast: template.builtIn ? "Default restored" : "Template deleted" });
      reload();
    } catch (e) {
      setRemoveError((e as Error).message);
    } finally {
      setRemoving(false);
    }
  };

  return <section className="card notification-templates">
    <div className="cardhead">
      <h3>WhatsApp notification templates</h3>
      <button className="primary" disabled={!data || removing} onClick={() => setEditing(blank)}>Create WhatsApp template</button>
    </div>
    {(error || removeError) && <div className="error" role="alert">{error || removeError}</div>}
    {!data && !error && <p className="muted" role="status">Loading templates...</p>}
    {data && <ul className="maillog">{data.map((template) => <li key={template.id}>
      <b>{template.name}</b>
      <div className="maillog-r">
        <button disabled={removing} onClick={() => setPreviewing(template)} aria-label={`Preview ${template.name}`}>Preview</button>
        <button disabled={removing} onClick={() => setEditing(template)} aria-label={`Edit ${template.name}`}>Edit</button>
        {template.modified && <button disabled={removing} onClick={() => remove(template)}>{template.builtIn ? "Restore default" : "Delete"}</button>}
      </div>
    </li>)}</ul>}
    {previewing && <Modal title={`Preview ${previewing.name}`} onClose={() => setPreviewing(null)} wide
      footer={<button className="primary" onClick={() => setPreviewing(null)}>Done</button>}>
      <p className="muted">Sample order #1015</p>
      <WhatsAppMessagePreview text={renderWhatsAppMessage(previewing, sample)} />
    </Modal>}
    {editing && <WhatsAppTemplateEditor template={editing} onClose={() => setEditing(null)}
      onSaved={() => { setEditing(null); reload(); }} />}
  </section>;
}
