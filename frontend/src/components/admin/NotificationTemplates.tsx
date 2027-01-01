"use client";

import { useState } from "react";
import { announcementFields, restockFields } from "../../../../shared/whatsappTemplates";
import { api } from "@/lib/api";
import { useCan } from "@/lib/perms";
import { useApi } from "./hooks";
import { Modal } from "./Modal";
import { EmailFrame } from "./NoticeModal";

type Template = { id: string; name: string; subject: string; body: string; builtIn: boolean; modified: boolean };
const path = "/settings/notification-templates";
const blank: Template = { id: "", name: "", subject: "", body: "", builtIn: false, modified: false };

function TemplateEditor({ template, fields, close, saved }: { template: Template; fields: string[]; close: () => void; saved: () => void }) {
  const [form, setForm] = useState({ name: template.name, subject: template.subject, body: template.body });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = form.name !== template.name || form.subject !== template.subject || form.body !== template.body;
  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(template.id ? `${path}/${template.id}` : path, { method: template.id ? "PUT" : "POST", json: form, toast: "Template saved" });
      saved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return <Modal title={template.id ? "Edit email template" : "Create email template"} onClose={close} wide dirty={dirty} closeDisabled={busy}
    footer={<><button disabled={busy} onClick={() => { if (!dirty || confirm("Discard your changes?")) close(); }}>Cancel</button>
      <button form="notification-template" type="submit" className="primary" disabled={busy || !dirty}>{busy ? "Saving…" : "Save template"}</button></>}>
    <form id="notification-template" onSubmit={save} className="notification-template-form">
      {error && <div className="error" role="alert">{error}</div>}
      <label className="field">Name<input value={form.name} maxLength={100} required onChange={(e) => setForm({ ...form, name: e.target.value })} disabled={busy} /></label>
      <label className="field">Subject<input value={form.subject} maxLength={200} required onChange={(e) => setForm({ ...form, subject: e.target.value })} disabled={busy} /></label>
      <label className="field">Message (HTML or plain text)
        <textarea className="notification-message-source" rows={14} value={form.body} maxLength={12000} required spellCheck={false}
          aria-describedby="notification-message-help" onChange={(e) => setForm({ ...form, body: e.target.value })} disabled={busy} />
      </label>
      <p className="muted" id="notification-message-help">Use HTML for headings, lists, links, tables, and inline styles. For example, <code>{'<p>Hi {{customer.first_name}},</p>'}</code>. {template.id === "announcement" ? "Sent from Existing Orders." : template.id === "restock" ? "Names come from matching customer emails. Guests are greeted with Hi there." : template.id === "order_confirmation" ? "Placeholders control where order details appear." : "Order details are added automatically."}</p>
      {template.id === "order_confirmation" && <p className="muted">
        Edit the copy, headings, and button labels directly in the HTML. The summary, contact, and payment placeholders insert the details for each order. Keep the <code>data-order-section</code> attributes for conditional sections.
      </p>}
      {template.id === "pickup_booking_invitation" && <p className="muted">The Book your pickup button uses the private link generated for each order. You can also insert <code>{"{{pickup.booking_link}}"}</code> in the message.</p>}
      {template.id === "pickup_booking_confirmation" && <p className="muted">Sent automatically after booking. Use <code>{"{{pickup.date}}"}</code>, <code>{"{{pickup.time}}"}</code>, and <code>{"{{pickup.address}}"}</code> for the booked appointment.</p>}
      <details className="notification-details">
        <summary>Available placeholders</summary>
        <p>Copy a placeholder into the subject or message to insert its value for each order.</p>
        <div className="notification-fields">{fields.map((field) => <code key={field}>{`{{${field}}}`}</code>)}</div>
      </details>
    </form>
  </Modal>;
}

function TemplatePreview({ template, onClose }: { template: Template; onClose: () => void }) {
  const { data, error } = useApi<{ to: string; subject: string; html: string; attachment: string | null }>(
    `${path}/${encodeURIComponent(template.id)}/preview`,
  );

  return <Modal title={`Preview ${template.name}`} onClose={onClose} wide>
    {error && <div className="error" role="alert">{error}</div>}
    {!data && !error && <p className="muted" role="status">Loading preview…</p>}
    {data && <>
      <p className="muted">This preview uses sample details.</p>
      <div className="nt-subject">
        <div><small>To</small>{data.to}</div>
        <div><small>Subject</small>{data.subject}</div>
        {data.attachment && <div><small>Attachment</small>{data.attachment}</div>}
      </div>
      <EmailFrame html={data.html} title={`${template.name} email body`} />
    </>}
  </Modal>;
}

function TemplateList() {
  const { data, error, reload } = useApi<{ templates: Template[]; fields: string[]; confirmationFields: string[] }>(path);
  const [editing, setEditing] = useState<Template | null>(null);
  const [previewing, setPreviewing] = useState<Template | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const remove = async (template: Template) => {
    if (!confirm(template.builtIn ? `Restore the default for "${template.name}"?` : `Delete "${template.name}"?`)) return;
    setRemoving(true);
    setRemoveError("");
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
      <h3>Order email templates</h3>
      <div className="cardactions"><button className="primary" onClick={() => setEditing(blank)} disabled={!data || removing}>Create template</button></div>
    </div>
    {(error || removeError) && <div className="error" role="alert">{error || removeError}</div>}
    {!data && !error && <p className="muted">Loading templates…</p>}
    {!!data && <ul className="maillog">{data.templates.map((template) => (
      <li key={template.id}>
        <div><b>{template.name}</b><div className="muted">{template.subject}</div></div>
        <div className="maillog-r">
          <button onClick={() => setPreviewing(template)} disabled={removing} aria-label={`Preview ${template.name}`}>Preview</button>
          <button onClick={() => setEditing(template)} disabled={removing}>Edit</button>
          {template.modified && <button onClick={() => remove(template)} disabled={removing}>{template.builtIn ? "Restore default" : "Delete"}</button>}
        </div>
      </li>
    ))}</ul>}
    {previewing && <TemplatePreview template={previewing} onClose={() => setPreviewing(null)} />}
    {editing && data && <TemplateEditor template={editing} fields={editing.id === "announcement" ? [...announcementFields] : editing.id === "restock" ? [...restockFields] : editing.id === "order_confirmation" ? [...data.fields, ...data.confirmationFields] : data.fields} close={() => setEditing(null)} saved={() => { setEditing(null); reload(); }} />}
  </section>;
}

export function NotificationTemplates() {
  const { can } = useCan();
  return can("settings.manage") ? <TemplateList /> : null;
}
