"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { useCan } from "@/lib/perms";
import type { FaqItem } from "@/lib/store";
import { toast } from "@/lib/toast";
import { useApi } from "./hooks";
import { Modal } from "./Modal";
import { plainTextToEditorHtml, RichTextEditor } from "./RichTextEditor";
import { useDirty, useUnsavedGuard } from "./unsaved";

type Summary = { id: string; name: string; shortcode: string };
type Group = Summary & { items: FaqItem[] };

const path = "/online-store/sections/faq";
const formId = "faq-group-form";
const questionLimit = 100;
const blankGroup: Group = { id: "", name: "", shortcode: "", items: [{ q: "", a: "" }] };

async function copyShortcode(shortcode: string) {
  try {
    await navigator.clipboard.writeText(shortcode);
    toast.success("Shortcode copied");
  } catch {
    toast.error("Select and copy the shortcode manually.");
  }
}

function GroupEditor({ group, canManage, onClose, onChange, onDelete }: {
  group: Group;
  canManage: boolean;
  onClose: () => void;
  onChange: () => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(group.name);
  const [items, setItems] = useState(() => group.items.map((item, key) => ({ ...item, key })));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const nextKey = useRef(items.length);
  const pending = useRef(false);
  const { dirty } = useDirty({ name, items });

  function editItem(key: number, changes: Partial<FaqItem>) {
    setItems((current) => current.map((item) => item.key === key ? { ...item, ...changes } : item));
  }

  async function save() {
    if (pending.current || !canManage) return false;
    const body = { name: name.trim(), items: items.map(({ q, a, format }) => ({ q: q.trim(), a: a.trim(), format })) };
    if (!body.name || body.items.some(({ q, a }) => !q || !a)) {
      setError("Enter a group name and complete every question and answer.");
      return false;
    }

    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await api(group.id ? path + "/" + group.id : path, {
        method: group.id ? "PUT" : "POST",
        json: body,
        toast: "FAQ group saved",
      });
      allow();
      onChange();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const { guard, allow } = useUnsavedGuard(dirty && canManage, save);

  function cancel() {
    if (dirty && !confirm("Discard your changes?")) return;
    allow();
    onClose();
  }

  return (
    <>
      {guard}
      <div className="crumbbar"><button type="button" className="link crumb" onClick={cancel} disabled={busy}>FAQ groups</button></div>
      <div className="pagehead">
        <div><h2 style={{ overflowWrap: "anywhere" }}>{group.name || "Add FAQ group"}</h2></div>
        {canManage && (
          <div className="headtools">
            <button type="submit" form={formId} className="primary" disabled={busy}>{busy ? "Working…" : "Save group"}</button>
          </div>
        )}
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      <form id={formId} onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="card">
          <div className="field">
            <label htmlFor="faq-name">Group name</label>
            <input id="faq-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={190} required readOnly={!canManage || busy} />
          </div>
          {group.shortcode && (
            <>
              <div className="field">
                <label htmlFor="faq-shortcode">Shortcode</label>
                <input id="faq-shortcode" value={group.shortcode} readOnly onFocus={(e) => e.currentTarget.select()} />
              </div>
              <button type="button" onClick={() => void copyShortcode(group.shortcode)}>Copy shortcode</button>
            </>
          )}
        </div>
        <div className="card">
          <h3>Questions and answers</h3>
          {items.map(({ key, q, a, format }, index) => (
            <div className="card" key={key}>
              <div className="field">
                <label htmlFor={"faq-q-" + key}>Question {index + 1}</label>
                <input id={"faq-q-" + key} value={q} onChange={(e) => editItem(key, { q: e.target.value })} maxLength={300} required readOnly={!canManage || busy} />
              </div>
              <div className="field">
                <label>Answer</label>
                <RichTextEditor
                  label={"Answer " + (index + 1)}
                  placeholder="Write the answer"
                  value={format === "html" ? a : plainTextToEditorHtml(a)}
                  onChange={(html) => editItem(key, { a: html, format: "html" })}
                  resetKey={String(key)}
                  readOnly={!canManage || busy}
                />
              </div>
              {canManage && items.length > 1 && (
                <button type="button" className="danger" disabled={busy} onClick={() => setItems((current) => current.filter((item) => item.key !== key))}>Remove question</button>
              )}
            </div>
          ))}
          {canManage && items.length < questionLimit && (
            <button type="button" disabled={busy} onClick={() => {
              const key = nextKey.current++;
              setItems((current) => [...current, { key, q: "", a: "" }]);
            }}>Add question</button>
          )}
        </div>
        {canManage && (
          <div className="savebar">
            {group.id && <button type="button" className="danger" disabled={busy} onClick={onDelete}>Delete group</button>}
            <span style={{ flex: 1 }} />
            <button type="submit" className="primary" disabled={busy}>{busy ? "Working…" : "Save group"}</button>
          </div>
        )}
      </form>
    </>
  );
}

export function FaqGroups() {
  const { can } = useCan();
  const canManage = can("online_store.manage");
  const { data, error, reload } = useApi<Summary[]>(path);
  const [group, setGroup] = useState<Group | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Summary | null>(null);
  const pending = useRef(false);

  async function runListAction(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setActionError("");
    try {
      await action();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function open(id: string) {
    return runListAction(async () => setGroup(await api<Group>(path + "/" + id)));
  }

  function duplicate(id: string) {
    return runListAction(async () => {
      await api(path + "/" + id + "/duplicate", { method: "POST", toast: "FAQ group duplicated" });
      reload();
    });
  }

  function askToDelete(row: Summary) {
    setActionError("");
    setDeleteTarget(row);
  }

  function closeDelete() {
    setDeleteTarget(null);
    setActionError("");
  }

  function finishChange() {
    setGroup(null);
    reload();
  }

  function remove(row: Summary) {
    return runListAction(async () => {
      await api(path + "/" + row.id, { method: "DELETE", toast: "FAQ group deleted" });
      closeDelete();
      finishChange();
    });
  }

  const content = group ? (
    <GroupEditor group={group} canManage={canManage} onClose={() => setGroup(null)} onChange={finishChange} onDelete={() => askToDelete(group)} />
  ) : (
    <>
      <div className="pagehead">
        <h2>FAQ groups</h2>
        {canManage && <div className="headtools"><button className="primary" disabled={busy} onClick={() => { setActionError(""); setGroup(blankGroup); }}>Add FAQ group</button></div>}
      </div>
      <div className="card">
        <p>Paste a shortcode in its own paragraph where you want the FAQ group to appear in storefront content.</p>
        {(error || (!deleteTarget && actionError)) && <div className="error" role="alert">{(!deleteTarget && actionError) || error}</div>}
        {!data && !error && <p className="muted" role="status">Loading FAQ groups…</p>}
        {data?.length === 0 && <p className="muted">No FAQ groups yet.</p>}
        {!!data?.length && (
          <div className="tablescroll">
            <table className="faq-groups-table">
              <thead><tr><th scope="col">Group</th><th scope="col">Shortcode</th><th scope="col">Actions</th></tr></thead>
              <tbody>
                {data.map((row) => (
                  <tr key={row.id}>
                    <td><strong>{row.name}</strong>{row.id === "home" && <div className="muted">Homepage FAQ</div>}</td>
                    <td><code>{row.shortcode}</code></td>
                    <td>
                      <div className="actions">
                        <button onClick={() => void copyShortcode(row.shortcode)}>Copy shortcode</button>
                        <button disabled={busy} onClick={() => void open(row.id)}>{canManage ? "Edit" : "View"}</button>
                        {canManage && <button disabled={busy} onClick={() => void duplicate(row.id)}>Duplicate</button>}
                        {canManage && (
                          <button className="danger" disabled={busy} onClick={() => askToDelete(row)}>Delete</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );

  return (
    <>
      <div inert={!!deleteTarget}>{content}</div>
      {deleteTarget && (
        <Modal
          title="Delete FAQ group?"
          onClose={closeDelete}
          closeDisabled={busy}
          dismissOnScrim={false}
          footer={
            <>
              <button type="button" autoFocus disabled={busy} onClick={closeDelete}>Cancel</button>
              <button type="button" style={{ color: "#b42318" }} disabled={busy} onClick={() => void remove(deleteTarget)}>
                {busy ? "Deleting…" : "Delete group"}
              </button>
            </>
          }
        >
          <p>Are you sure you want to delete <strong>{deleteTarget.name}</strong>?</p>
          <p>{deleteTarget.id === "home"
            ? "This removes the FAQ section from the homepage and from any page using its shortcode."
            : "The FAQ will disappear from any page that uses its shortcode."}</p>
          {actionError && <div className="error" role="alert">{actionError}</div>}
        </Modal>
      )}
    </>
  );
}
