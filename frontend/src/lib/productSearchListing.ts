import { Parser } from "htmlparser2";

const textBlocks = new Set(["address", "blockquote", "br", "div", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "li", "p", "tr"]);

function descriptionText(html: string) {
  const parts: string[] = [];
  const boundary = (tag: string) => {
    if (textBlocks.has(tag)) parts.push(" ");
  };
  new Parser({ onopentag: boundary, onclosetag: boundary, ontext: (text) => parts.push(text) }).end(html);
  return parts.join("").replace(/\s+/gu, " ").trim();
}

export function productSearchListing(product: { title: string; description: string; seoTitle?: string; seoDescription?: string }) {
  const title = product.title.trim();
  const text = descriptionText(product.description) || title;
  const characters = Array.from(text);
  const excerpt = characters.length > 160 ? characters.slice(0, 159).join("") : text;
  const wordEnd = excerpt.lastIndexOf(" ");
  const description = characters.length > 160 ? (wordEnd > 120 ? excerpt.slice(0, wordEnd) : excerpt) + "…" : excerpt;
  return { title: product.seoTitle?.trim() || title, description: product.seoDescription?.trim() || description };
}
