import { DomUtils, parseDocument } from "htmlparser2";
import sanitizeHtml from "sanitize-html";

const tags = [
  "p", "br", "strong", "b", "em", "i", "u", "s", "sub", "sup", "ul", "ol", "li", "a",
  "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "code", "pre", "hr", "span", "div",
  "table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td",
];
const markup = new RegExp(`<(?:!doctype|!--|(?:${tags.join("|")}|html|head|body|script|style|iframe))(?=[\\s/>])`, "i");
export const isEmailHtml = (message: string) => markup.test(message);

const color = /^(?:#[0-9a-f]{3}|#[0-9a-f]{6}|[a-z]{1,20})$/i;
const length = /^(?:0|\d+(?:\.\d+)?(?:px|pt|em|rem|%))$/i;
const spacing = /^(?:0|\d+(?:\.\d+)?(?:px|pt|em|rem|%))(?:\s+(?:0|\d+(?:\.\d+)?(?:px|pt|em|rem|%))){0,3}$/i;
const border = /^(?:0|none|\d+px\s+(?:solid|dotted|dashed)\s+(?:#[0-9a-f]{3}|#[0-9a-f]{6}|[a-z]{1,20}))$/i;

export function renderEmailHtml(source: string, visibleSections?: readonly string[], inlineImages?: ReadonlySet<string>) {
  const html = sanitizeHtml(source, {
    allowedTags: inlineImages ? [...tags, "img"] : tags,
    allowedAttributes: {
      "*": visibleSections ? ["style", "data-order-section"] : ["style"],
      a: ["href"], img: ["src", "alt", "width", "height"], table: ["role", "width", "align", "cellpadding", "cellspacing", "border"],
      td: ["colspan", "rowspan", "width", "align", "valign"], th: ["colspan", "rowspan", "width", "align", "valign"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["cid", "data"] },
    allowProtocolRelative: false,
    nonTextTags: ["script", "style", "textarea", "option", "title", "iframe", "object", "svg", "math"],
    exclusiveFilter: ({ tag, attribs }) => {
      if (tag === "img") return !attribs.src;
      const section = attribs["data-order-section"];
      return !!visibleSections && !!section && !visibleSections.includes(section);
    },
    transformTags: {
      img: (tagName, attribs) => {
        if (!inlineImages?.has(attribs.src)) delete attribs.src;
        return { tagName, attribs };
      },
      a: (tagName, attribs) => {
        if (!/^(?:https?:\/\/|mailto:|tel:)/i.test(attribs.href?.trim() ?? "")) delete attribs.href;
        return { tagName, attribs };
      },
    },
    allowedStyles: {
      "*": {
        color: [color], background: [color], "background-color": [color],
        "font-family": [/^[a-z0-9 ,'"-]{1,100}$/i], "font-size": [length], "font-weight": [/^(?:normal|bold|[1-9]00)$/i],
        "font-style": [/^(?:normal|italic|oblique)$/i], "line-height": [length, /^\d+(?:\.\d+)?$/],
        "text-align": [/^(?:left|right|center|justify)$/i], "text-decoration": [/^(?:none|underline|line-through)$/i],
        "white-space": [/^(?:normal|pre|pre-wrap|pre-line|nowrap)$/i],
        margin: [spacing], "margin-top": [length], "margin-bottom": [length], "margin-left": [length], "margin-right": [length],
        padding: [spacing], "padding-top": [length], "padding-bottom": [length], "padding-left": [length], "padding-right": [length],
        border: [border], "border-top": [border], "border-bottom": [border], "border-collapse": [/^(?:collapse|separate)$/i],
        "border-radius": [length], width: [length], "max-width": [length], "vertical-align": [/^(?:top|middle|bottom|baseline)$/i],
        display: [/^(?:block|inline|inline-block)$/i],
      },
    },
  }).trim();

  const withBreaks = html
    .replace(/<a\b[^>]*\shref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_tag, href, label) => href === label ? label : `${label} (${href})`)
    .replace(/<(?:br|hr)\s*\/?>/gi, "\n")
    .replace(/<li(?:\s[^>]*)?>/gi, "- ")
    .replace(/<\/(?:p|div|h[1-6]|ul|ol|blockquote|table|pre)>/gi, "\n\n")
    .replace(/<\/(?:li|tr)>/gi, "\n")
    .replace(/<\/(?:th|td)>/gi, "\t");
  const text = DomUtils.textContent(parseDocument(withBreaks)).replace(/[ \t]+\n/g, "\n").replace(/\n\s*\n/g, "\n\n").trim();
  return { html, text };
}
