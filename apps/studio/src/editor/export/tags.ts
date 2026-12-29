/** What the parts of a page mean, read from the page itself, for the structure of a PDF. */
import type { Tag } from "@rune/print";
import { keyOf } from "./layout.ts";

const ROLES: Record<string, string> = {
  h1: "H1",
  h2: "H2",
  h3: "H3",
  h4: "H4",
  h5: "H5",
  h6: "H6",
  p: "P",
  small: "P",
  figcaption: "P",
  button: "P",
  a: "Link",
  ul: "L",
  ol: "L",
  li: "LI",
  table: "Table",
  thead: "THead",
  tbody: "TBody",
  tfoot: "TFoot",
  tr: "TR",
  th: "TH",
  td: "TD",
  blockquote: "BlockQuote",
  article: "Art",
  section: "Sect",
  nav: "Sect",
  aside: "Sect",
  main: "Sect",
  header: "Sect",
  footer: "Sect",
};
const HEADING = /^H[1-6]$/;

const spoken = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();

/** The part that holds what is written in an element: that of its node, and of its paragraph. */
export function tagOf(el: Element): string | undefined {
  const holder = el.closest("[data-rune-id],[data-rune-part]");
  const key = holder && keyOf(holder);
  if (!holder || !key) return undefined;
  const at = blocksOf(holder).findIndex((b) => b.contains(el));
  return at >= 0 ? `${key}#${at}` : key;
}

const blocksOf = (el: Element) => [...el.querySelectorAll(":scope > .rl, :scope > .rli")];

/** What a picture shows, "" for decoration, or null when the element is no picture. */
function pictureText(el: Element): string | null {
  if (el.getAttribute("role") === "img") return el.getAttribute("aria-label") ?? "";
  if (el.localName === "img") return el.getAttribute("alt") ?? "";
  const img = el.querySelector(":scope > .rp-v img");
  return img ? (img.getAttribute("alt") ?? "") : null;
}

export function tagsOf(doc: Document): Tag[] {
  const view = doc.defaultView!;
  const visit = (el: Element, around: string): Tag[] => {
    if (el.getAttribute("aria-hidden") === "true" || el.matches("script,style,template")) return [];
    if (view.getComputedStyle(el).display === "none") return [];
    const lang = el.getAttribute("lang") || around;
    const inner = () => [...el.children].flatMap((child) => visit(child, lang));
    const key = keyOf(el);
    if (!key) return inner();
    const picture = pictureText(el);
    if (picture === "") return [];
    const { x, y } = el.getBoundingClientRect();
    const own = {
      id: key,
      ...(lang !== around && { lang }),
    };
    if (picture !== null) return [{ role: "Figure", ...own, alt: picture, children: [] }];

    const blocks = blocksOf(el);
    if (blocks[0]?.matches(".rli")) {
      const items = blocks.map((_, i): Tag => {
        const body: Tag = { role: "LBody", id: `${key}#${i}`, children: [] };
        return { role: "LI", children: [body] };
      });
      return [{ role: "L", ...own, numbered: el.localName === "ol", children: items }];
    }
    const role = ROLES[el.localName] ?? (blocks.length || hasWords(el) ? "P" : "Div");
    if (HEADING.test(role)) return [{ role, ...own, title: spoken(el), x, y, children: inner() }];
    if (blocks.length) {
      const parts = blocks.map((_, i): Tag => ({ role: "P", id: `${key}#${i}`, children: [] }));
      return [{ role: role === "P" ? "Div" : role, ...own, children: parts }];
    }
    const children = inner();
    if (role === "LI") {
      // The body of an item holds whatever is in it, its own words too.
      return [{ role, children: [{ role: "LBody", ...own, children }] }];
    }
    const scope =
      role === "TH" ? { scope: el.closest("thead") ? ("Column" as const) : ("Row" as const) } : {};
    const numbered = el.localName === "ol" && { numbered: true };
    return [{ role, ...own, ...scope, ...numbered, children }];
  };
  const lang = doc.documentElement.lang;
  return [...doc.body.children].flatMap((el) => visit(el, lang));
}

const hasWords = (el: Element) =>
  [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== "");
