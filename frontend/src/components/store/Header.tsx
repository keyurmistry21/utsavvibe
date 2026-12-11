"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CartLink } from "./CartLink";
import { MarketSwitcher } from "./MarketSwitcher";
import { WishLink } from "./wishlistContext";
import { storeSearchPath, type SearchGroup } from "@/lib/storeSearch";
import { SearchGroups } from "./SearchGroups";

export type NavItem = { label: string; href: string; children?: { label: string; href: string }[] };

function SearchIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </svg>
  );
}

// Header with a drop-down "mega" menu for items that have sub-links, and a slide-down menu on phones.
export function Header({ code, name, logo, items, markets, current }: { code: string; name: string; logo: string; items: NavItem[]; markets: { id: string; code: string; name: string; currency: string; on: boolean }[]; current: { code: string; currency: string } }) {
  const [open, setOpen] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const [sub, setSub] = useState<number | null>(null);
  const nav = useRef<HTMLElement>(null);
  const searchDialog = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState<{ code: string; query: string; groups: SearchGroup[] | null }>();
  const q = query.trim();
  const results = preview?.code === code && preview.query === q ? preview.groups : undefined;
  const searchPage = "/" + code + "/search?" + new URLSearchParams({ q });

  useEffect(() => {
    if (!searchOpen || !q) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/store" + storeSearchPath(code, q, true), { signal: controller.signal });
        if (!response.ok) throw new Error("Search unavailable");
        const { groups } = await response.json() as { groups: SearchGroup[] };
        if (!controller.signal.aborted) setPreview({ code, query: q, groups });
      } catch {
        if (!controller.signal.aborted) setPreview({ code, query: q, groups: null });
      }
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [code, q, searchOpen]);

  useEffect(() => {
    const away = (e: MouseEvent) => { if (nav.current && !nav.current.contains(e.target as Node)) setOpen(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(null); setMenu(false); } };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, []);
  const close = () => { setOpen(null); setMenu(false); };

  return (
    <header className="sf-head">
      <div className="sf-head-inner">
        <button type="button" className="sf-burger" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">{menu ? <path d="M5 5l14 14M19 5L5 19" /> : <path d="M4 7h16M4 12h16M4 17h16" />}</svg>
        </button>
        <Link href={`/${code}`} className="logo" aria-label={name} onClick={close}><img src={logo} alt={name} width={150} height={77} /></Link>
        <nav aria-label="Main" ref={nav} className={menu ? "open" : ""}>
          {items.map((m, i) => m.children?.length ? (
            <div key={i} className={`mm ${open === i ? "on" : ""} ${sub === i ? "sub-on" : ""}`} onMouseEnter={() => setOpen(i)} onMouseLeave={() => setOpen(null)}>
              <div className="mm-top">
                <Link href={m.href} onClick={close}>{m.label}</Link>
                <button type="button" className="mm-caret" aria-label={`${m.label} menu`} aria-expanded={open === i || sub === i} onClick={() => { setOpen(open === i ? null : i); setSub(sub === i ? null : i); }}>
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
                </button>
              </div>
              <div className="mm-panel">
                <ul className={m.children.length > 6 ? "cols" : ""}>
                  {m.children.map((c, j) => <li key={j}><Link href={c.href} onClick={close}>{c.label}</Link></li>)}
                </ul>
              </div>
            </div>
          ) : <Link key={i} href={m.href} onClick={close}>{m.label}</Link>)}
        </nav>
        <div className="sf-right">
          <button
            type="button"
            className="sf-search-trigger"
            aria-label="Search the store"
            aria-haspopup="dialog"
            onClick={(e) => {
              close();
              e.currentTarget.focus();
              searchDialog.current?.showModal();
              setSearchOpen(true);
              searchInput.current?.focus();
            }}
          >
            <SearchIcon />
          </button>
          <WishLink market={code} />
          <Link href={`/${code}/account`} className="sf-acct" aria-label="Account"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></svg></Link>
          <CartLink market={code} />
          <MarketSwitcher current={current} markets={markets} />
        </div>
      </div>
      <dialog
        ref={searchDialog}
        className="sf-search-drawer"
        aria-labelledby="sf-search-title"
        onClose={() => { setSearchOpen(false); setPreview(undefined); }}
        onClick={(e) => {
          if (e.target !== e.currentTarget) return;
          const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect();
          if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) {
            e.currentTarget.close();
          }
        }}
      >
        <div className="sf-search-heading">
          <h2 id="sf-search-title">Search the store</h2>
          <button type="button" className="sf-search-close" aria-label="Close search" onClick={() => searchDialog.current?.close()}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <form action={`/${code}/search`} method="get" role="search" onSubmit={() => searchDialog.current?.close()}>
          <div className="searchbox sf-search-field">
            <SearchIcon />
            <input ref={searchInput} type="search" name="q" value={query} onChange={(e) => setQuery(e.target.value)} maxLength={80} placeholder="Search the store" aria-label="Search the store" />
          </div>
          <button type="submit" className="primary">Search</button>
        </form>
        {q && (
          <div className="sf-search-results">
            <div role="status" aria-live="polite">
              {results === undefined && <p className="muted">Searching…</p>}
              {results === null && <p className="muted">Search suggestions are unavailable.</p>}
              {results?.length === 0 && <p>No results found. Try a different search.</p>}
            </div>
            {results && <SearchGroups groups={results} onNavigate={() => searchDialog.current?.close()} />}
            <Link className="sf-search-all" href={searchPage} prefetch={false} onClick={() => searchDialog.current?.close()}>
              View All Results
            </Link>
          </div>
        )}
      </dialog>
    </header>
  );
}
