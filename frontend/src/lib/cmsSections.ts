import { DomUtils, ElementType, parseDocument } from "htmlparser2";

type HtmlNode = ReturnType<typeof parseDocument>["children"][number];
type HtmlElement = Extract<HtmlNode, { name: string; children: HtmlNode[] }>;
const isElement = (node: HtmlNode): node is HtmlElement => node.type === ElementType.Tag;

export function splitCmsSections(html: string, count: number) {
  const nodes = parseDocument(html, { withStartIndices: true, withEndIndices: true }).children;
  const headings = nodes.filter(isElement).filter((node) => /^h[1-6]$/.test(node.name));
  if (headings.length !== count || html.slice(0, headings[0].startIndex!).trim()) return null;

  return headings.map((heading, index) => ({
    title: DomUtils.textContent(heading).trim(),
    html: html.slice(heading.endIndex! + 1, headings[index + 1]?.startIndex ?? html.length),
  }));
}

export function leadingLabel(element: HtmlElement, tagNames: string[]) {
  const label = element.children.find((node) => node.type !== "text" || node.data.trim());
  if (!label || label.type !== ElementType.Tag || !tagNames.includes(label.name)) return null;
  const title = DomUtils.textContent(label).trim().replace(/\.$/, "");
  if (!title) return null;
  return { title, label };
}

export function splitCmsIntro(html: string, tagNames: string[]) {
  const nodes = parseDocument(html, { withStartIndices: true, withEndIndices: true }).children;
  const intro = nodes.find((node) => node.type !== "text" || node.data.trim());
  if (!intro || intro.type !== ElementType.Tag || intro.name !== "p") return { title: "", html };

  const lead = leadingLabel(intro, tagNames);
  if (!lead) return { title: "", html };

  const remaining = intro.children.slice(intro.children.indexOf(lead.label) + 1);
  const hasCopy = remaining.some((node) => node.type !== "text" || node.data.trim());
  return {
    title: lead.title,
    html: hasCopy
      ? html.slice(0, lead.label.startIndex!) + html.slice(lead.label.endIndex! + 1).trimStart()
      : html.slice(0, intro.startIndex!) + html.slice(intro.endIndex! + 1),
  };
}
