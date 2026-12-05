import { DomUtils, ElementType, parseDocument } from "htmlparser2";

export function extractIntro(content: { html: string }, tags: string[]) {
  const document = parseDocument(content.html);
  const [paragraph] = document.children.filter((node) => node.type !== ElementType.Text || node.data.trim());
  if (paragraph?.type !== ElementType.Tag || paragraph.name !== "p") return { smallTitle: "", html: content.html };
  const first = paragraph.children.findIndex((node) => node.type !== ElementType.Text || node.data.trim());
  const lead = paragraph.children[first];
  if (lead?.type !== ElementType.Tag || !tags.includes(lead.name)) return { smallTitle: "", html: content.html };
  const smallTitle = DomUtils.textContent(lead).trim().replace(/\.$/, "");
  if (!smallTitle || smallTitle.length > 200) return { smallTitle: "", html: content.html };
  const rest = paragraph.children.slice(first + 1);
  paragraph.children = rest;
  if (!DomUtils.textContent(paragraph).trim() && !rest.some((node) => node.type === ElementType.Tag)) DomUtils.removeElement(paragraph);
  return { smallTitle, html: DomUtils.getOuterHTML(document).trim() };
}
