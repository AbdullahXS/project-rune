/** A tiny typed element tree shared by the SVG and HTML emitters. */
export interface ElementNode {
  tag: string;
  attrs: Record<string, string>;
  children: (ElementNode | string)[];
}

export const element = (
  tag: string,
  attrs: Record<string, string> = {},
  children: (ElementNode | string)[] = [],
): ElementNode => ({ tag, attrs, children });

const VOID = new Set(["area", "base", "br", "col", "hr", "img", "input", "link", "meta", "source"]);
const NAME = /^[a-zA-Z][a-zA-Z0-9:_-]*$/;
// Characters that XML forbids and HTML treats as errors (tab, LF and CR are fine).
// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping them is the point
const CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

export const escapeText = (s: string): string =>
  s.replace(CONTROLS, "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export const escapeAttr = (s: string): string =>
  escapeText(s).replaceAll('"', "&quot;").replaceAll("'", "&#39;");

/**
 * Serialise without adding any whitespace, so inline layout matches a DOM built element by element.
 * Tag and attribute names are validated; text and values are always escaped.
 */
export function serializeElement(node: ElementNode | string): string {
  if (typeof node === "string") return escapeText(node);
  if (!NAME.test(node.tag) || /^(?:script|style)$/i.test(node.tag)) {
    throw new Error(`Refusing to serialise element: ${node.tag}`);
  }
  let attrs = "";
  for (const [name, value] of Object.entries(node.attrs)) {
    if (!NAME.test(name) || /^on/i.test(name)) throw new Error(`Refusing attribute: ${name}`);
    attrs += ` ${name}="${escapeAttr(value)}"`;
  }
  const open = `<${node.tag}${attrs}>`;
  if (VOID.has(node.tag)) return open;
  return `${open}${node.children.map(serializeElement).join("")}</${node.tag}>`;
}
