import { DomUtils, ElementType, parseDocument } from "htmlparser2";

const containers = new Set(["div", "blockquote", "ul", "ol", "li", "table", "thead", "tbody", "tr", "td", "th"]);
const textContainers = new Set(["div", "blockquote", "li", "td", "th"]);
const formatting = new Set(["span", "strong", "em", "u", "s", "sub", "sup", "br"]);

type ContentNode = ReturnType<typeof parseDocument>["children"][number];
type Placement = { start: number; end: number; id: string };

function textOnly(node: ContentNode): boolean {
  return node.type === ElementType.Text || (node.type === ElementType.Tag && formatting.has(node.name) && node.children.every(textOnly));
}

// Match complete shortcode blocks in sanitized HTML, leaving inline text, attributes and code samples alone.
export function findShortcodePlacements(html: string, name: string, idPattern: string): Placement[] {
  if (!html.includes("[" + name + ":")) return [];
  const code = "\\[" + name + ":(" + idPattern + ")\\]";
  const shortcode = new RegExp("^" + code + "$");
  const shortcodeLine = new RegExp("^[\\t ]*" + code + "[\\t ]*(?=\\r?$)", "gm");
  const placements: Placement[] = [];

  function visit(nodes: ContentNode[], canEmbedText: boolean) {
    for (const node of nodes) {
      if (node.startIndex === null || node.endIndex === null) continue;
      if (node.type === ElementType.Text && canEmbedText) {
        const start = node.startIndex;
        const text = html.slice(start, node.endIndex + 1);
        for (const match of text.matchAll(shortcodeLine)) {
          placements.push({ start: start + match.index, end: start + match.index + match[0].length, id: match[1] });
        }
      }
      if (node.type !== ElementType.Tag) continue;
      if (canEmbedText && (node.name === "p" || node.name === "div") && node.children.every(textOnly)) {
        const match = DomUtils.innerText(node).trim().match(shortcode);
        if (match) {
          placements.push({ start: node.startIndex, end: node.endIndex + 1, id: match[1] });
          continue;
        }
      }
      if (containers.has(node.name)) visit(node.children, textContainers.has(node.name));
    }
  }

  visit(parseDocument(html, { withStartIndices: true, withEndIndices: true }).children, true);
  return placements;
}
