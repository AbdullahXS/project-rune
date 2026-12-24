/**
 * The small part of Markdown the user guide is written in: headings, paragraphs, lists, tables,
 * fenced code, inline code, bold and links. Everything else is plain text; HTML is never read.
 */

export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "bold"; children: Inline[] }
  | { type: "link"; href: string; children: Inline[] };

export interface ListItem {
  content: Inline[];
  /** A list indented under this item. */
  sub?: List;
}
export interface List {
  type: "list";
  ordered: boolean;
  items: ListItem[];
}

export type Block =
  | { type: "heading"; level: number; id: string; content: Inline[] }
  | { type: "paragraph"; content: Inline[] }
  | { type: "code"; text: string }
  | { type: "table"; head: Inline[][]; rows: Inline[][][] }
  | List;

/** Web addresses and places in this document. Anything else stays text. */
const SAFE_LINK = /^(?:https?:\/\/|#)/i;

const INLINE = /`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^()\s]+)\)/;

export function parseInline(source: string): Inline[] {
  const out: Inline[] = [];
  const text = (value: string) => {
    if (!value) return;
    const last = out.at(-1);
    if (last?.type === "text") last.text += value;
    else out.push({ type: "text", text: value });
  };
  let rest = source;
  for (let found = INLINE.exec(rest); found; found = INLINE.exec(rest)) {
    const [all, code, bold, label, href] = found;
    text(rest.slice(0, found.index));
    if (code !== undefined) out.push({ type: "code", text: code });
    else if (bold !== undefined) out.push({ type: "bold", children: parseInline(bold) });
    else if (SAFE_LINK.test(href!)) {
      out.push({ type: "link", href: href!, children: parseInline(label!) });
    } else text(label!);
    rest = rest.slice(found.index + all.length);
  }
  text(rest);
  return out;
}

export const plainText = (content: readonly Inline[]): string =>
  content.map((c) => ("text" in c ? c.text : plainText(c.children))).join("");

export const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");

const HEADING = /^(#{1,6})\s+(.*)$/;
const ITEM = /^(\s*)(?:([-*])|\d+\.)\s+(.*)$/;
const FENCE = /^```/;

const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

/** Comments are for whoever edits the file; outside code they are removed. */
const withoutComments = (source: string): string =>
  source
    .split(/(^```[\s\S]*?^```)/m)
    .map((part) => (part.startsWith("```") ? part : part.replace(/<!--[\s\S]*?(?:-->|$)/g, "")))
    .join("");

export function parseMarkdown(source: string): Block[] {
  const lines = withoutComments(source.replace(/\r\n?/g, "\n")).split("\n");
  const blocks: Block[] = [];
  const ids = new Map<string, number>();
  let i = 0;

  const starts = (line: string) =>
    HEADING.test(line) || ITEM.test(line) || FENCE.test(line) || line.startsWith("|");

  const list = (indent: number): List => {
    const ordered = !ITEM.exec(lines[i]!)![2];
    const items: (ListItem & { text: string })[] = [];
    while (i < lines.length) {
      const found = ITEM.exec(lines[i]!);
      if (!found) {
        // An indented line carries the item on.
        const last = items.at(-1);
        if (!last || !/^\s+\S/.test(lines[i]!)) break;
        last.text += ` ${lines[i]!.trim()}`;
        i++;
        continue;
      }
      const at = found[1]!.length;
      if (at < indent) break;
      if (at > indent && items.length > 0) {
        items.at(-1)!.sub = list(at);
        continue;
      }
      items.push({ content: [], text: found[3]! });
      i++;
    }
    return {
      type: "list",
      ordered,
      items: items.map(({ text, sub }) => ({ content: parseInline(text), ...(sub && { sub }) })),
    };
  };

  while (i < lines.length) {
    const line = lines[i]!;
    const heading = HEADING.exec(line);
    if (!line.trim()) i++;
    else if (heading) {
      const content = parseInline(heading[2]!.trim());
      const base = slug(plainText(content)) || "section";
      const seen = ids.get(base) ?? 0;
      ids.set(base, seen + 1);
      blocks.push({
        type: "heading",
        level: heading[1]!.length,
        id: seen ? `${base}-${seen}` : base,
        content,
      });
      i++;
    } else if (FENCE.test(line)) {
      const code: string[] = [];
      for (i++; i < lines.length && !FENCE.test(lines[i]!); i++) code.push(lines[i]!);
      i++;
      blocks.push({ type: "code", text: code.join("\n") });
    } else if (line.startsWith("|") && /^\|[\s:|-]+$/.test(lines[i + 1] ?? "")) {
      const head = cells(line).map(parseInline);
      const rows: Inline[][][] = [];
      for (i += 2; i < lines.length && lines[i]!.startsWith("|"); i++) {
        rows.push(cells(lines[i]!).map(parseInline));
      }
      blocks.push({ type: "table", head, rows });
    } else if (ITEM.test(line)) {
      blocks.push(list(ITEM.exec(line)![1]!.length));
    } else {
      const text = [line.trim()];
      for (i++; i < lines.length && lines[i]!.trim() && !starts(lines[i]!); i++) {
        text.push(lines[i]!.trim());
      }
      blocks.push({ type: "paragraph", content: parseInline(text.join(" ")) });
    }
  }
  return blocks;
}

/** One heading of level 2 or 3 and what stands under it, or the opening before the first. */
export interface Section {
  id: string;
  title: string;
  /** 2 or 3; the opening counts as 2. */
  level: number;
  /** For a level 3 section, the level 2 section it belongs to. */
  parent: string | null;
  blocks: Block[];
  /** Lower case, for searching. */
  text: string;
}

const listText = (list: List): string =>
  list.items.map((i) => `${plainText(i.content)} ${i.sub ? listText(i.sub) : ""}`).join(" ");

function blockText(block: Block): string {
  switch (block.type) {
    case "code":
      return block.text;
    case "list":
      return listText(block);
    case "table":
      return [block.head, ...block.rows].flat().map(plainText).join(" ");
    default:
      return plainText(block.content);
  }
}

export function toSections(blocks: readonly Block[]): Section[] {
  const out: Section[] = [];
  let parent: string | null = null;
  const open = (id: string, title: string, level: number) => {
    out.push({
      id,
      title,
      level,
      parent: level === 3 ? parent : null,
      blocks: [],
      text: title.toLowerCase(),
    });
    if (level === 2) parent = id;
  };
  for (const block of blocks) {
    const starts = block.type === "heading" && (block.level === 2 || block.level === 3);
    if (starts) open(block.id, plainText(block.content), block.level);
    else if (out.length === 0) {
      open("top", block.type === "heading" ? plainText(block.content) : "Guide", 2);
      parent = null;
    }
    const section = out.at(-1)!;
    section.blocks.push(block);
    if (!starts) section.text += ` ${blockText(block).toLowerCase()}`;
  }
  return out;
}

/**
 * The sections holding every word of the query. A level 2 title that matches brings its parts with
 * it, and a matching part keeps the heading above it.
 */
export function searchSections(sections: readonly Section[], query: string): Section[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...sections];
  const has = (text: string) => words.every((w) => text.includes(w));
  const whole = new Set(
    sections.filter((s) => s.level === 2 && has(s.title.toLowerCase())).map((s) => s.id),
  );
  const found = sections.filter((s) => has(s.text) || whole.has(s.id) || whole.has(s.parent ?? ""));
  const keep = new Set(found.flatMap((s) => [s.id, s.parent]));
  return sections.filter((s) => keep.has(s.id));
}
