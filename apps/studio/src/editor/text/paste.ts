/** Text from the clipboard with its basic formatting, through an allow-list. */
import {
  MAX_TEXT,
  normalizeRuns,
  SafeHrefSchema,
  type TextFormat,
  TextRunsSchema,
  type TextSegment,
  textSegments,
} from "@rune/document";

/** Our own clipboard entry keeps every format; it is checked like any other input. */
export const RUNE_TEXT = "application/x-rune-text";

const MAX_HTML = 2_000_000;
const SKIP = new Set([
  "SCRIPT",
  "STYLE",
  "TEMPLATE",
  "NOSCRIPT",
  "HEAD",
  "TITLE",
  "IFRAME",
  "OBJECT",
  "SVG",
  "MATH",
  "TEXTAREA",
  "SELECT",
]);
const BLOCKS = new Set([
  "P",
  "DIV",
  "LI",
  "UL",
  "OL",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "BLOCKQUOTE",
  "PRE",
  "TR",
  "TABLE",
  "SECTION",
  "ARTICLE",
  "HEADER",
  "FOOTER",
  "FIGCAPTION",
]);

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters is the point
const CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Plain words as a node can hold them. */
export function cleanText(raw: string, single: boolean): string {
  const text = raw
    .slice(0, MAX_HTML)
    .replace(/\r\n?/g, "\n")
    .replace(CONTROLS, "")
    .replaceAll("\u00a0", " ");
  return single ? text.replace(/\s*\n\s*/g, " ") : text;
}

function formatFor(el: Element, outer: TextFormat): TextFormat {
  const f: TextFormat = { ...outer };
  switch (el.tagName) {
    case "B":
    case "STRONG":
      f.weight = 700;
      break;
    case "I":
    case "EM":
      f.italic = true;
      break;
    case "U":
    case "INS":
      f.underline = true;
      break;
    case "S":
    case "STRIKE":
    case "DEL":
      f.strike = true;
      break;
    case "SUP":
      f.script = "super";
      break;
    case "SUB":
      f.script = "sub";
      break;
    case "A": {
      const href = SafeHrefSchema.safeParse(el.getAttribute("href")?.trim() ?? "");
      if (href.success && !href.data.startsWith("#")) {
        f.href = href.data;
        f.underline = true;
      }
      break;
    }
  }
  // Word processors write bold and italic as styles, and undo them the same way.
  const style = (el as HTMLElement).style;
  const weight = style?.fontWeight;
  if (weight) {
    if (weight === "bold" || Number(weight) >= 600) f.weight = 700;
    else delete f.weight;
  }
  if (style?.fontStyle === "italic") f.italic = true;
  else if (style?.fontStyle === "normal") delete f.italic;
  const line = `${style?.textDecoration ?? ""} ${style?.textDecorationLine ?? ""}`;
  if (line.includes("underline")) f.underline = true;
  if (line.includes("line-through")) f.strike = true;
  return f;
}

/** Words and basic formatting of an HTML fragment. The parser runs nothing and loads nothing. */
export function segmentsFromHtml(html: string, single: boolean): TextSegment[] {
  const doc = new DOMParser().parseFromString(html.slice(0, MAX_HTML), "text/html");
  const out: TextSegment[] = [];
  const ends = (s: string) => out.length === 0 || (out.at(-1)?.text.endsWith(s) ?? false);
  const breakLine = () => {
    if (out.length > 0 && !ends("\n")) out.push({ text: "\n" });
  };
  const visit = (node: Node, format: TextFormat, pre: boolean) => {
    if (node.nodeType === 3) {
      let text = cleanText(node.nodeValue ?? "", false);
      if (!pre) text = text.replace(/\s+/g, " ");
      if (!pre && (ends("\n") || ends(" "))) text = text.replace(/^ /, "");
      if (text) out.push(Object.keys(format).length > 0 ? { text, format } : { text });
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (SKIP.has(el.tagName.toUpperCase())) return;
    if (el.tagName === "BR") {
      out.push({ text: "\n" });
      return;
    }
    const block = BLOCKS.has(el.tagName);
    if (block) breakLine();
    const own = formatFor(el, format);
    for (const child of el.childNodes) visit(child, own, pre || el.tagName === "PRE");
    if (block) breakLine();
  };
  visit(doc.body, {}, false);
  while (out.at(-1)?.text === "\n") out.pop();
  return single ? out.map((s) => ({ ...s, text: s.text.replaceAll("\n", " ") })) : out;
}

function segmentsFromRune(raw: string): TextSegment[] | null {
  try {
    const data = JSON.parse(raw) as { text?: unknown; runs?: unknown };
    const runs = TextRunsSchema.safeParse(data.runs);
    if (typeof data.text !== "string" || data.text.length > MAX_TEXT || !runs.success) return null;
    return textSegments(data.text, normalizeRuns(data.text, runs.data));
  } catch {
    return null;
  }
}

/** The best form the clipboard offers. */
export function pastedSegments(
  data: Pick<DataTransfer, "getData">,
  options: { single: boolean; plain: boolean },
): TextSegment[] {
  const { single, plain } = options;
  if (!plain) {
    const own = data.getData(RUNE_TEXT);
    const rune = own ? segmentsFromRune(own) : null;
    if (rune) return rune.map((s) => ({ ...s, text: cleanText(s.text, single) }));
    const html = data.getData("text/html");
    if (html) {
      const segments = segmentsFromHtml(html, single);
      if (segments.length > 0) return segments;
    }
  }
  const text = cleanText(data.getData("text/plain"), single);
  return text ? [{ text }] : [];
}
