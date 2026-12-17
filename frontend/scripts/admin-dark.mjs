// Builds src/app/admin-dark.generated.css: the charcoal glass look of Admin Home and Reports applied to every other admin page.
// It reads the light admin rules in styles.css and fields.css and re-emits their colour declarations, mapped to dark,
// under `.admin main.content.is-dark` (one specificity step higher, same order, so the cascade between rules is kept).
// Hand-tuned pieces (cards, buttons, modals, glows) live in src/app/admin-dark.css, loaded after the generated file.
// Run after changing admin colours in styles.css or fields.css:  node frontend/scripts/admin-dark.mjs
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const postcss = require("postcss");
const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.join(here, "../src/app");
const D = ".admin main.content.is-dark";

// ---------- colours ----------
const NAMED = { white: [255, 255, 255, 1], black: [0, 0, 0, 1] };
function parse(tok) {
  const t = tok.toLowerCase();
  if (NAMED[t]) return NAMED[t];
  if (t[0] === "#") {
    let h = t.slice(1);
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  const m = t.match(/rgba?\(([^)]*)\)/);
  if (!m) return null;
  const p = m[1].split(/[\s,/]+/).filter(Boolean).map((x) => (x.endsWith("%") ? parseFloat(x) / 100 : parseFloat(x)));
  if (p.length < 3 || p.some((x) => Number.isNaN(x))) return null;
  return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
}
function hsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
const r2 = (x) => Math.round(x * 1000) / 1000;
const W = (a) => `rgba(255,255,255,${r2(a)})`;
const HSLA = (h, s, l, a = 1) => (a >= 1 ? `hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)` : `hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}% / ${r2(a)})`);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

function mapBg(c) {
  const [h, s, l] = hsl(c), a = c[3];
  if (a === 0) return null;
  if (a < 1) {
    if (l < 0.3) return W(clamp(a * 1.3, 0.03, 0.22));
    if (l > 0.7 && s < 0.25) return W(clamp(a * 0.16 + 0.03, 0.03, 0.14));
    if (s >= 0.25) return HSLA(h, Math.min(s, 0.8), 0.6, clamp(a, 0.08, 0.28));
    return null;
  }
  if (l >= 0.7) return s < 0.25 ? W(clamp(0.045 + (1 - l) * 0.9, 0.045, 0.16)) : HSLA(h, Math.min(s, 0.75), 0.6, 0.16);
  if (l < 0.3 && s < 0.25) return W(0.14);
  return null;
}
function mapText(c) {
  const [h, s, l] = hsl(c), a = c[3];
  if (l >= 0.55 || a === 0) return null;
  if (s < 0.25) return HSLA(30, 0.12, clamp(0.97 - l * 0.7, 0.6, 0.95), a);
  return HSLA(h, Math.min(s, 0.85), clamp(1 - l * 0.5, 0.68, 0.85), a);
}
function mapLine(c) {
  const [h, s, l] = hsl(c), a = c[3];
  if (a === 0) return null;
  if (a < 1) {
    if (l < 0.3) return W(clamp(a * 1.4, 0.06, 0.3));
    if (s >= 0.25 && l < 0.7) return HSLA(h, Math.min(s, 0.8), 0.62, clamp(a, 0.2, 0.5));
    return null;
  }
  if (l > 0.6) return s < 0.25 ? W(clamp(0.06 + (1 - l) * 0.6, 0.06, 0.2)) : HSLA(h, Math.min(s, 0.8), 0.6, 0.35);
  if (s < 0.25) return W(0.3);
  return HSLA(h, Math.min(s, 0.85), 0.62);
}
function mapFill(c) {
  const [, , l] = hsl(c);
  return l > 0.7 ? mapBg(c) : mapText(c);
}

const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b/g;
// the light theme's green brand becomes Home's orange
const BRAND = { "#1f2a12": "#ec6733", "#34520f": "#f07440", "#4f7d12": "#f8964d", "#7fb02a": "#fbb57d", "#95bf47": "#f8964d" };
// the light theme's blue (focus rings, links, selected states) becomes the same orange
const BLUE = new Set(["0,91,211", "79,140,240"]);
const swap = (v, fn) => v.replace(COLOR_RE, (tok) => {
  if (BRAND[tok.toLowerCase()]) return fn === mapLine ? "rgba(248,150,77,.55)" : BRAND[tok.toLowerCase()];
  const t = tok.toLowerCase();
  if (t === "#005bd3" || t === "#4f8cf0") return fn === mapText ? "#f8a462" : "#f8964d";
  const c = parse(tok);
  if (c && c[3] < 1 && BLUE.has(c.slice(0, 3).join(","))) return `rgba(248,150,77,${r2(Math.min(c[3] * 1.6, 0.6))})`;
  return (c && fn(c)) || tok;
});
function splitTop(v) {
  const out = []; let depth = 0, cur = "";
  for (const ch of v) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out;
}
function mapShadow(v) {
  return splitTop(v).map((part) => {
    const nums = part.replace(COLOR_RE, "").trim().split(/\s+/).filter((x) => /^-?[\d.]/.test(x));
    const ring = /\binset\b/.test(part) || nums.length < 3 || parseFloat(nums[2]) === 0;
    return swap(part, (c) => {
      if (ring) return mapLine(c);
      const [, , l] = hsl(c);
      return l < 0.3 ? `rgba(0,0,0,${r2(clamp(c[3] * 2.2, 0.2, 0.6))})` : mapLine(c);
    });
  }).join(",");
}

const PROPS = {
  background: (v) => swap(v, mapBg), "background-color": (v) => swap(v, mapBg), "background-image": (v) => swap(v, mapBg),
  color: (v) => swap(v, mapText), "-webkit-text-fill-color": (v) => swap(v, mapText), "caret-color": (v) => swap(v, mapText),
  "text-decoration-color": (v) => swap(v, mapLine),
  fill: (v) => swap(v, mapFill), stroke: (v) => swap(v, mapFill),
  "box-shadow": mapShadow,
  "scrollbar-color": () => "rgba(255,255,255,.18) transparent",
};
const isLineProp = (p) => /^(border|outline)(-|$)/.test(p) && !/radius|width|style|collapse|spacing|image|offset/.test(p);

// ---------- selectors ----------
// Already dark or not part of the page (sidebar, Home, Reports, previews of the storefront, print labels, login).
const SKIP = /\.(?:side|setpanel|storepop|storesw|sidefoot|shell|navlbl|results|searchbox|label4x6|lbl|login|fieldpreview|toast|pf-pv|pf-pop-card|pf-popup|pf-serp|pf-logo-pad)(?![\w-])|\.(?:hx|rp|sbx)(?:-|(?![\w-]))|preview|(?:^|[\s>+~])(?:main|html|body)(?![\w-])|:root/;
function toDark(sel, file) {
  sel = sel.trim();
  if (SKIP.test(sel.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, ""))) return null;
  if (file === "fields.css") {
    const m = sel.match(/^(\[data-fields="[^"]+"\])\s+(.+)$/);
    return m ? `${m[1]} ${D} ${m[2]}` : null;
  }
  if (sel.startsWith(".admin ")) return `${D} ${sel.slice(7)}`;
  if (sel.startsWith(".selectpop") && !sel.includes("store")) return `html:has(${D}) ${sel}`;
  // unscoped rules (e.g. `.ep-card`) count when their first class is used by admin code and never by the storefront
  const first = sel.match(/^\.([\w-]+)/);
  if (first && ADMIN_CLASSES.has(first[1]) && !STORE_CLASSES.has(first[1])) return `${D} ${sel}`;
  return null;
}

function classesIn(dirs) {
  const set = new Set();
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(f.name)) {
        const src = fs.readFileSync(p, "utf8");
        for (const m of src.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{"([^"]*)"\})/g)) {
          for (const c of (m[1] ?? m[2] ?? m[3]).replace(/\$\{[^}]*\}/g, " ").split(/\s+/)) if (/^[\w-]+$/.test(c)) set.add(c);
        }
        for (const m of src.matchAll(/["'`]([a-z][\w-]*(?:\s+[a-z][\w-]*)*)["'`]/g)) for (const c of m[1].split(/\s+/)) if (c.includes("-")) set.add(c);
      }
    }
  };
  dirs.forEach((d) => walk(path.join(here, "../src", d)));
  return set;
}
const ADMIN_CLASSES = classesIn(["components/admin", "app/admin"]);
const STORE_CLASSES = classesIn(["components/store", "app/[market]"]);

function build(file) {
  const root = postcss.parse(fs.readFileSync(path.join(app, file), "utf8"));
  const out = postcss.root();
  const parentFor = new Map();
  root.walkRules((rule) => {
    let inPrint = false, inKeyframes = false;
    for (let p = rule.parent; p && p.type !== "root"; p = p.parent) {
      if (p.type === "atrule" && /keyframes/.test(p.name)) inKeyframes = true;
      if (p.type === "atrule" && /print/.test(p.params)) inPrint = true;
    }
    if (inKeyframes || inPrint) return;
    const sels = rule.selectors.map((s) => toDark(s, file)).filter(Boolean);
    if (!sels.length) return;
    const decls = [];
    rule.each((d) => {
      if (d.type !== "decl") return;
      const prop = d.prop.toLowerCase();
      let fn = PROPS[prop] ?? (isLineProp(prop) ? (v) => swap(v, mapLine) : null);
      // blue focus animations get orange twins defined in admin-dark.css
      if (!fn && /^animation(-name)?$/.test(prop) && /\b(fieldGlow|ringPulse)\b/.test(d.value)) fn = (v) => v.replace(/\b(fieldGlow|ringPulse)\b/, "$1Dark");
      if (!fn) return;
      decls.push(postcss.decl({ prop: d.prop, value: fn(d.value), important: d.important }));
    });
    if (!decls.length) return;
    const nr = postcss.rule({ selectors: sels });
    decls.forEach((d) => nr.append(d));
    // keep @media / @supports wrappers
    let target = out;
    const chain = [];
    for (let p = rule.parent; p && p.type !== "root"; p = p.parent) chain.unshift(p);
    for (const at of chain) {
      if (at.type !== "atrule") continue;
      const key = target === out ? `${at.name} ${at.params}` : null;
      let next = key && parentFor.get(key);
      if (!next || target !== out) {
        next = postcss.atRule({ name: at.name, params: at.params });
        target.append(next);
        if (key) parentFor.set(key, next);
      }
      target = next;
    }
    if (target === out) parentFor.clear(); // keep source order: a later @media block must not hoist above plain rules
    target.append(nr);
  });
  return out.toString();
}

const banner = "/* GENERATED by frontend/scripts/admin-dark.mjs from styles.css + fields.css. Do not edit: change the source or admin-dark.css. */\n";
const css = banner + "@media screen {\n" + build("styles.css") + "\n" + build("fields.css") + "\n}\n";
fs.writeFileSync(path.join(app, "admin-dark.generated.css"), css);
console.log("wrote admin-dark.generated.css", (css.length / 1024).toFixed(1) + " KB");
