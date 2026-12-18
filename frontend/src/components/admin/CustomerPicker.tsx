"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type CustHit } from "@/lib/api";
import { Plus } from "../Icons";
import { useCan } from "@/lib/perms";

const PAGE = 30;

// Search box with expandable results: "Create a new customer" first, then every customer (loads more as you scroll).
export function CustomerPicker({ onPick, onCreate }: { onPick: (c: CustHit) => void; onCreate: (query: string) => void }) {
  const { can } = useCan();
  const picker = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<CustHit[]>([]);
  const [more, setMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0); // ignore responses that arrive after the query changed

  const load = useCallback(async (query: string, offset: number) => {
    const my = ++seq.current;
    setLoading(true);
    try {
      const rows = await api<CustHit[]>(`/customers/search?q=${encodeURIComponent(query)}&limit=${PAGE}&offset=${offset}`);
      if (my !== seq.current) return;
      setItems((cur) => (offset === 0 ? rows : [...cur, ...rows]));
      setMore(rows.length === PAGE);
    } catch {
      if (my === seq.current) setMore(false);
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => load(q.trim(), 0), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [q, open, load]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: MouseEvent) => {
      if (event.target instanceof Node && !picker.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("click", closeOutside);
    return () => document.removeEventListener("click", closeOutside);
  }, [open]);

  return (
    <div ref={picker} className="custpicker"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        search.current?.focus();
        setOpen(false);
      }}
    >
      <div className="searchfield">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 19a8 8 0 100-16 8 8 0 000 16zM21 21l-4.3-4.3" /></svg>
        <input
          ref={search}
          aria-label="Search or create a customer"
          placeholder="Search or create a customer"
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onClick={() => setOpen(true)}
          onFocus={() => setOpen(true)}
        />
      </div>
      {open && (
        <div
          className="custlist"
          onScroll={(e) => {
            const el = e.currentTarget;
            if (more && !loading && el.scrollTop + el.clientHeight >= el.scrollHeight - 40) load(q.trim(), items.length);
          }}
        >
          {can("customers.create") && (
            <button type="button" className="create" onClick={() => { setOpen(false); onCreate(q); }}>
              <Plus />Create a new customer{q.trim() ? ` “${q.trim()}”` : ""}
            </button>
          )}
          {items.map((c) => (
            <button key={c.id} type="button" className="hit" onClick={() => { setOpen(false); onPick(c); }}>
              <span>{c.name || c.phone || c.email}</span>
              {(c.name ? c.email || c.phone : c.name ? "" : c.email && c.phone ? c.email : "") && <small>{c.name ? c.email || c.phone : c.email}</small>}
            </button>
          ))}
          {loading && <div className="muted" style={{ padding: 10 }}>Loading…</div>}
          {!loading && !items.length && <div className="muted" style={{ padding: 10 }}>{q.trim() ? "No customers found." : "No customers yet."}</div>}
        </div>
      )}
    </div>
  );
}
