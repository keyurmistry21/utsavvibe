"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { useCan } from "@/lib/perms";
import type { FaqItem } from "@/lib/store";
import { toast } from "@/lib/toast";
import { ArrowLeft } from "../Icons";
import { useApi } from "./hooks";
import { Modal } from "./Modal";
import { plainTextToEditorHtml, RichTextEditor } from "./RichTextEditor";
import { useDirty, useUnsavedGuard } from "./unsaved";

type Summary = { id: string; name: string; shortcode: string; count?: number };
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

// answers are rich HTML (or older plain text): the plain words, for "is it empty?" and search
function htmlText(a: string, format?: string) { return format === "html" ? a.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ") : a; }
const escapeText = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");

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
    if (!body.name || body.items.some(({ q, a, format }) => !q || !htmlText(a, format).trim())) {
      setError("Enter a group name and complete every question and answer. Incomplete ones are outlined in red.");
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

  const [open, setOpen] = useState<Set<number>>(() => new Set(items.length === 1 ? [items[0].key] : []));
  const [tried, setTried] = useState(false); // after a failed save, empty fields are outlined
  const [find, setFind] = useState("");
  const [preview, setPreview] = useState(true);
  const toggle = (key: number) => setOpen((o) => { const n = new Set(o); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const move = (i: number, d: number) => setItems((cur) => { const j = i + d; if (j < 0 || j >= cur.length) return cur; const n = [...cur]; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const addQuestion = () => {
    const key = nextKey.current++;
    setItems((cur) => [...cur, { key, q: "", a: "" }]);
    setOpen((o) => new Set(o).add(key));
    setTimeout(() => { const el = document.getElementById("faq-q-" + key); el?.scrollIntoView({ block: "center", behavior: "smooth" }); el?.focus({ preventScroll: true }); }, 60);
  };
  const dupQuestion = (i: number) => setItems((cur) => { const key = nextKey.current++; const n = [...cur]; n.splice(i + 1, 0, { ...cur[i], key }); setOpen((o) => new Set(o).add(key)); return n; });
  const needle = find.trim().toLowerCase();
  const empty = (x: { q: string; a: string; format?: string }) => !x.q.trim() || !htmlText(x.a, x.format).trim();
  const filled = items.filter((x) => !empty(x)).length;
  const allOpen = open.size >= items.length && items.length > 0;
  const submit = () => {
    setTried(true);
    const bad = items.filter(empty).map((x) => x.key);
    if (bad.length) setOpen((o) => new Set([...o, ...bad])); // show what needs filling in
    void save();
  };

  return (
    <>
      {guard}
      <div className="crumbbar fq-back"><button type="button" className="link crumb" onClick={cancel} disabled={busy}><ArrowLeft />FAQ groups</button></div>
      <div className="pagehead">
        <div><h2 style={{ overflowWrap: "anywhere" }}>{name.trim() || group.name || "New FAQ group"}</h2><p className="muted" style={{ margin: "2px 0 0" }}>{items.length} question{items.length === 1 ? "" : "s"}{dirty && canManage ? " · unsaved changes" : ""}</p></div>
        {canManage && (
          <div className="headtools">
            <button type="button" onClick={() => setPreview(!preview)}>{preview ? "Hide preview" : "Show preview"}</button>
            <button type="button" form={formId} className="primary" disabled={busy} onClick={submit}>{busy ? "Saving…" : "Save group"}</button>
          </div>
        )}
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      <form id={formId} onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className={`fq-layout ${preview ? "" : "nopv"}`}>
          <div className="fq-main">
            <div className="card fq-top">
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="faq-name">Group name</label>
                <input id="faq-name" className={tried && !name.trim() ? "fq-bad" : ""} value={name} onChange={(e) => setName(e.target.value)} maxLength={190} placeholder="e.g. Shipping and delivery" readOnly={!canManage || busy} />
              </div>
              {group.shortcode && (
                <div className="fq-code">
                  <span>Show it on a page with</span>
                  <button type="button" className="fq-chip" onClick={() => void copyShortcode(group.shortcode)} title="Copy shortcode"><code>{group.shortcode}</code><i>Copy</i></button>
                </div>
              )}
            </div>

            <div className="fq-bar">
              <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search your questions" aria-label="Search questions" />
              <button type="button" onClick={() => setOpen(allOpen ? new Set() : new Set(items.map((x) => x.key)))}>{allOpen ? "Collapse all" : "Expand all"}</button>
            </div>

            <ol className="fq-list">
              {items.map(({ key, q, a, format }, index) => {
                if (needle && !(q + " " + htmlText(a, format)).toLowerCase().includes(needle)) return null;
                const isOpen = open.has(key);
                const bad = tried && empty({ q, a, format });
                return (
                  <li key={key} className={`fq-item ${isOpen ? "open" : ""} ${bad ? "bad" : ""}`}>
                    <div className="fq-head">
                      <button type="button" className="fq-title" aria-expanded={isOpen} onClick={() => toggle(key)}>
                        <b className="fq-no">{index + 1}</b>
                        <span className={q.trim() ? "" : "muted"}>{q.trim() || "New question"}</span>
                        <svg className="fq-chev" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8l5 5 5-5" /></svg>
                      </button>
                      {canManage && (
                        <span className="fq-tools">
                          <button type="button" aria-label="Move up" title="Move up" disabled={busy || index === 0} onClick={() => move(index, -1)}>↑</button>
                          <button type="button" aria-label="Move down" title="Move down" disabled={busy || index === items.length - 1} onClick={() => move(index, 1)}>↓</button>
                          <button type="button" aria-label="Duplicate question" title="Duplicate" disabled={busy || items.length >= questionLimit} onClick={() => dupQuestion(index)}>⧉</button>
                          {items.length > 1 && <button type="button" className="rm" aria-label="Remove question" title="Remove" disabled={busy} onClick={() => setItems((cur) => cur.filter((x) => x.key !== key))}>✕</button>}
                        </span>
                      )}
                    </div>
                    {isOpen && (
                      <div className="fq-body">
                        <div className="field">
                          <label htmlFor={"faq-q-" + key}>Question<span className="pf-count">{q.length}/300</span></label>
                          <input id={"faq-q-" + key} className={bad && !q.trim() ? "fq-bad" : ""} value={q} onChange={(e) => editItem(key, { q: e.target.value })} maxLength={300} placeholder="What do customers ask?" readOnly={!canManage || busy} />
                        </div>
                        <div className="field" style={{ marginBottom: 0 }}>
                          <label>Answer</label>
                          <RichTextEditor
                            label={"Answer " + (index + 1)}
                            placeholder="Write the answer. You can use bold, lists and links."
                            value={format === "html" ? a : plainTextToEditorHtml(a)}
                            onChange={(html) => editItem(key, { a: html, format: "html" })}
                            resetKey={String(key)}
                            readOnly={!canManage || busy}
                          />
                          {bad && !htmlText(a, format).trim() && <div className="ferr"><span>Write an answer</span></div>}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
            {needle && !items.some(({ q, a, format }) => (q + " " + htmlText(a, format)).toLowerCase().includes(needle)) && <p className="muted">No question matches “{find}”.</p>}
            {canManage && items.length < questionLimit && <button type="button" className="fq-add" disabled={busy} onClick={addQuestion}><b>+</b> Add a question</button>}
          </div>

          {preview && (
            <aside className="fq-side" aria-label="Preview">
              <div className="fq-pv">
                <span className="fq-pvh">Preview · how it looks on your shop</span>
                <h3>{name.trim() || "Frequently Asked Questions"}</h3>
                {items.filter((x) => x.q.trim()).slice(0, 8).map((x, i) => (
                  <details key={x.key} open={i === 0}>
                    <summary>{x.q}</summary>
                    {htmlText(x.a, x.format).trim() ? <div className="faq-answer" dangerouslySetInnerHTML={{ __html: x.format === "html" ? x.a : escapeText(x.a) }} /> : <p className="muted">No answer yet.</p>}
                  </details>
                ))}
                {!items.some((x) => x.q.trim()) && <p className="muted">Questions you add appear here.</p>}
                {items.filter((x) => x.q.trim()).length > 8 && <p className="muted">+ {items.filter((x) => x.q.trim()).length - 8} more</p>}
              </div>
            </aside>
          )}
        </div>
        {canManage && (
          <div className="savebar">
            {group.id && <button type="button" className="danger" disabled={busy} onClick={onDelete}>Delete group</button>}
            <span style={{ flex: 1 }} className="muted">{filled} of {items.length} complete{dirty ? " · unsaved changes" : ""}</span>
            <button type="button" disabled={busy} onClick={cancel}>Cancel</button>
            <button type="submit" className="primary" disabled={busy}>{busy ? "Saving…" : "Save group"}</button>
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
  const [find, setFind] = useState("");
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
      <p className="muted" style={{ margin: "0 0 14px" }}>Build a set of questions once, then show it anywhere: paste its shortcode on its own line in a page or post.</p>
      {(error || (!deleteTarget && actionError)) && <div className="error" role="alert">{(!deleteTarget && actionError) || error}</div>}
      {!data && !error && <p className="muted" role="status">Loading FAQ groups…</p>}
      {(data?.length ?? 0) > 5 && <input className="fq-find" type="search" placeholder="Search groups" aria-label="Search FAQ groups" value={find} onChange={(e) => setFind(e.target.value)} />}
      {data?.length === 0 && (
        <div className="fq-empty"><div aria-hidden>❓</div><b>No FAQ groups yet</b><span>Add your first group, for example “Shipping” or “Ordering”.</span>{canManage && <button className="primary" onClick={() => { setActionError(""); setGroup(blankGroup); }}>Add FAQ group</button>}</div>
      )}
      <div className="fq-cards">
        {(data ?? []).filter((r) => !find.trim() || r.name.toLowerCase().includes(find.trim().toLowerCase())).map((row) => (
          <div className="fq-card" key={row.id}>
            <button type="button" className="fq-card-main" disabled={busy} onClick={() => void open(row.id)} aria-label={`${canManage ? "Edit" : "View"} ${row.name}`}>
              <span className="fq-ico" aria-hidden>?</span>
              <b>{row.name}</b>
              <span className="muted">{row.count != null ? `${row.count} question${row.count === 1 ? "" : "s"}` : ""}{row.id === "home" ? `${row.count != null ? " · " : ""}Shown on the home page` : ""}</span>
            </button>
            <button type="button" className="fq-chip" onClick={() => void copyShortcode(row.shortcode)} title="Copy shortcode"><code>{row.shortcode}</code><i>Copy</i></button>
            <div className="fq-card-act">
              <button disabled={busy} onClick={() => void open(row.id)}>{canManage ? "Edit" : "View"}</button>
              {canManage && <button disabled={busy} onClick={() => void duplicate(row.id)}>Duplicate</button>}
              {canManage && <button className="danger" disabled={busy} onClick={() => askToDelete(row)}>Delete</button>}
            </div>
          </div>
        ))}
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
