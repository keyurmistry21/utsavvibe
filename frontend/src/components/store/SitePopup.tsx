"use client";

import { defaultOpeningTitle } from "@/lib/opening";

import { useCallback, useEffect, useRef, useState } from "react";

function MarketFlag({ market }: { market: string }) {
  const code = market.toUpperCase();
  const style = { display: "inline-block", verticalAlign: "middle", height: "1em", width: "auto" };
  if (code === "CA") return <svg style={style} viewBox="0 0 60 30">
    <path fill="white" d="M0 0H60V30H0Z" />
    <path fill="#d80621" d="M0 0H15V30H0ZM45 0H60V30H45ZM30 3L32 8L35 7L34 15L38 11L39 13L43 12L41 17L43 18L35 23L36 25L30.6 24L31 29H29L29.4 24L24 25L25 23L17 18L19 17L17 12L21 13L22 11L26 15L25 7L28 8Z" />
  </svg>;
  if (code === "US") return <svg style={style} viewBox="0 0 49.4 26">
    <path fill="white" d="M0 0H49.4V26H0Z" />
    {Array.from({length: 7}, (_, i) => <rect key={i} y={4*i} width="49.4" height="2" fill="#b22234" />)}
    <rect width="20" height="14" fill="#3c3b6e" />
    {Array.from({length: 9}, (_, row) => <g key={row}>
      {Array.from({length: 6-row%2}, (_, col) => <circle key={col} cx={(col*2+1+row%2)*20/12} cy={(row+1)*1.4} r=".56" fill="white" />)}
    </g>)}
  </svg>;
  if (code === "UK" || code === "GB") return <svg style={style} viewBox="0 0 60 30">
    <path fill="#012169" d="M0 0H60V30H0Z" />
    <path stroke="white" strokeWidth="6" d="M0 0L60 30M60 0L0 30" />
    <path fill="#c8102e" d="M0 0L30 15H25.53L0 2.24ZM60 0L30 15V12.76L55.53 0ZM60 30L30 15H34.47L60 27.76ZM0 30L30 15V17.24L4.47 30Z" />
    <path stroke="white" strokeWidth="10" d="M30 0V30M0 15H60" />
    <path stroke="#c8102e" strokeWidth="6" d="M30 0V30M0 15H60" />
  </svg>;
  return /^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...Array.from(code, c => 127397 + c.charCodeAt(0))) : code;
}

export function OpeningTitle({ market, name, title }: { title?: string; market: string; name: string }) {
  const heading = (title ?? defaultOpeningTitle).trim();
  if (!heading) return null;
  if (heading !== defaultOpeningTitle) return <>{heading}</>;
  return <>{heading} <span role="img" aria-label={name} title={name}><MarketFlag market={market} /></span></>;
}

export function OpeningTimer({ opensAt, preview, onEnd }: { opensAt: string; preview?: boolean; onEnd?: () => void }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const target = Date.parse(opensAt);
    const tick = () => {
      const seconds = Math.ceil((target - Date.now()) / 1000);
      if (seconds > 0) setLeft(seconds);
      else {
        clearInterval(timer);
        setLeft(0);
        onEnd?.();
      }
    };
    const timer = setInterval(tick, 1000);
    tick();
    return () => clearInterval(timer);
  }, [opensAt, onEnd]);

  if (left === null) return null;
  if (!left) return preview ? <p>Countdown ended. The regular announcement applies.</p> : null;
  const values = [Math.floor(left / 86400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
  return (
    <div role="timer" aria-label="Time until opening" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 4, margin: "16px 0 10px" }}>
      {["Days", "Hours", "Minutes", "Seconds"].map((unit, i) => (
        <div key={unit} style={{ background: "#fff4e5", color: "#791d32", borderRadius: 8, padding: "10px 0", fontSize: preview ? 10 : 11 }}>
          <strong style={{ display: "block", fontSize: preview ? 16 : 22, fontVariantNumeric: "tabular-nums" }}>{String(values[i]).padStart(2, "0")}</strong>
          {unit}
        </div>
      ))}
    </div>
  );
}

// Announcement pop-up (set under Online Store > Preferences). Shown once per visitor until the text changes.
export function SitePopup({ title: countdownTitle, regularTitle, text, opensAt: scheduled, market, name }: { regularTitle: string; name: string; market: string; title: string; text: string; opensAt?: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [expired, setExpired] = useState(() => !!scheduled && Date.parse(scheduled) <= Date.now());
  const expire = useCallback(() => setExpired(true), []);
  const opensAt = expired ? undefined : scheduled;
  const title = opensAt ? countdownTitle : regularTitle;
  const sig = opensAt ? "opening:" + JSON.stringify([market, opensAt, title, text])
    : "announcement:" + JSON.stringify([market, scheduled, title, text]);

  // A dismissed countdown must not suppress the announcement when opening time arrives.
  useEffect(() => {
    if (!opensAt) return;
    let timeout: ReturnType<typeof setTimeout>;
    const check = () => {
      const remaining = Date.parse(opensAt) - Date.now();
      if (remaining > 0) timeout = setTimeout(check, Math.min(remaining, 2147483647));
      else expire();
    };
    check();
    return () => clearTimeout(timeout);
  }, [opensAt, expire]);

  useEffect(() => {
    if (!opensAt && !title && !text) { setOpen(false); return; }
    try { if (localStorage.getItem(sig)) { setOpen(false); return; } } catch {}
    const t = setTimeout(() => setOpen(true), 1200);
    return () => clearTimeout(t);
  }, [sig, opensAt, title, text]);
  useEffect(() => {
    if (!open) return;
    box.current?.focus();
    const k = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  });
  const close = () => { setOpen(false); try { localStorage.setItem(sig, "1"); } catch {} };
  if (!open || (!opensAt && !title && !text)) return null;
  return (
    <div className="qv-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="site-popup" role="dialog" aria-modal="true" aria-label={opensAt ? (title === defaultOpeningTitle ? title + " " + name : title || "Opening countdown") : title || "Announcement"} tabIndex={-1} ref={box}>
        <button type="button" className="qv-x" aria-label="Close" onClick={close}>×</button>
        {opensAt ? <>
          {title && <h3><OpeningTitle title={title} market={market} name={name} /></h3>}
          <OpeningTimer opensAt={opensAt} onEnd={expire} />
        </> : title && <h3>{title}</h3>}
        {text && text.split(/\n\s*\n/).map((p, i) => <p key={i}>{p}</p>)}
      </div>
    </div>
  );
}
