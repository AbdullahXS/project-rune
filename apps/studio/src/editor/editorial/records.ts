/**
 * What is wrong with single records before many designs are made of them: cells that are empty,
 * pictures that are not in the project, words that do not fit where the design puts them.
 */
import {
  compose,
  FIELD_NAMES,
  fieldsIn,
  mergeRecords,
  noteOf,
  pageNodeIds,
  pictureFinder,
} from "@rune/compiler";
import { outputPages, type RuneDocument, type RuneNode } from "@rune/document";
import { layoutPage, loadResources } from "../export/layout.ts";

export type ProblemKind = "unknown" | "empty" | "picture" | "long";

export interface Problem {
  kind: ProblemKind;
  /** The column, or for words that do not fit, what is in the way. */
  field: string;
  /** Rows of the data, from 0. For an unknown column every one is concerned. */
  records: number[];
  /** Elements of the design, not of a single copy. */
  nodeIds: string[];
}

interface Use {
  column: number;
  field: string;
  picture: boolean;
  nodeIds: string[];
}

/** The fields an element holds, wherever they are written: words, links, cells, descriptions. */
function fieldsOf(node: RuneNode): string[] {
  const out: string[] = [];
  const visit = (value: unknown) => {
    if (typeof value === "string") out.push(...fieldsIn(value));
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") Object.values(value).forEach(visit);
  };
  visit([node.props, node.a11y]);
  return out.filter(
    (name) => !noteOf(name) && !(FIELD_NAMES as readonly string[]).includes(name.toLowerCase()),
  );
}

function usesOf(doc: RuneDocument): { uses: Use[]; unknown: Problem[] } {
  const columns = new Map(
    (doc.data?.columns ?? []).map((name, i) => [name.trim().toLowerCase(), i]),
  );
  const uses = new Map<string, Use>();
  const unknown = new Map<string, Problem>();
  const add = (name: string, nodeId: string, picture: boolean) => {
    const field = name.trim();
    const column = columns.get(field.toLowerCase());
    if (column === undefined) {
      const known = unknown.get(field.toLowerCase());
      if (known) known.nodeIds.push(nodeId);
      else {
        unknown.set(field.toLowerCase(), {
          kind: "unknown",
          field,
          records: [],
          nodeIds: [nodeId],
        });
      }
      return;
    }
    const key = `${column}${picture ? " picture" : ""}`;
    const use = uses.get(key);
    if (use) use.nodeIds.push(nodeId);
    else uses.set(key, { column, field: doc.data!.columns[column]!, picture, nodeIds: [nodeId] });
  };
  for (const node of fieldNodes(doc)) {
    for (const field of new Set(fieldsOf(node))) add(field, node.id, false);
    if (node.type === "image" && node.props.field) add(node.props.field, node.id, true);
  }
  return { uses: [...uses.values()], unknown: [...unknown.values()] };
}

/** Every element of the pages and of the parent pages they follow, without what is hidden. */
function fieldNodes(doc: RuneDocument): RuneNode[] {
  const out: RuneNode[] = [];
  const visit = (id: string) => {
    const node = doc.nodes[id];
    if (!node || node.hidden) return;
    out.push(node);
    for (const child of node.children) visit(child);
  };
  const pages = new Set(outputPages(doc));
  for (const id of pages) {
    const parent = doc.pages[id]?.parent?.pageId;
    if (parent) pages.add(parent);
    visit(doc.pages[id]?.rootId ?? "");
  }
  return out;
}

/** What the table alone shows, at once. */
export function checkCells(doc: RuneDocument, records: readonly number[]): Problem[] {
  const { data } = doc;
  if (!data) return [];
  const { uses, unknown } = usesOf(doc);
  const find = pictureFinder(doc);
  const problems = unknown.map((p) => ({ ...p, records: [...records] }));
  for (const { column, field, picture, nodeIds } of uses) {
    const at = { field, nodeIds: [...new Set(nodeIds)] };
    const cell = (record: number) => data.rows[record]?.[column]?.trim() ?? "";
    const empty = records.filter((record) => !cell(record));
    if (empty.length) problems.push({ kind: "empty", records: empty, ...at });
    if (!picture) continue;
    const lost = records.filter((record) => cell(record) && !find(cell(record)));
    if (lost.length) problems.push({ kind: "picture", records: lost, ...at });
  }
  return problems;
}

export interface WordBox {
  /** Lines of words as they were drawn. */
  lines: { left: number; top: number; right: number; bottom: number }[];
  /** Holds words from the data. */
  filled: boolean;
  /** Its words reach out of a box of a set size. */
  spills: boolean;
  /** Where its words may be: the page, or what cuts them off before. */
  room: { left: number; top: number; right: number; bottom: number };
  id: string;
  ancestors: readonly string[];
}

const SLACK = 2;
type Side = WordBox["room"];
const meet = (a: Side, b: Side) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > SLACK &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > SLACK;

/** Elements whose words from the data do not fit: cut off, out of the page or over other words. */
export function tooLong(boxes: readonly WordBox[]): string[] {
  return boxes
    .filter((box) => {
      if (!box.filled) return false;
      const { room } = box;
      if (box.spills) return true;
      const outside = box.lines.some(
        (l) =>
          l.left < room.left - SLACK ||
          l.top < room.top - SLACK ||
          l.right > room.right + SLACK ||
          l.bottom > room.bottom + SLACK,
      );
      if (outside) return true;
      return boxes.some(
        (other) =>
          other !== box &&
          !box.ancestors.includes(other.id) &&
          !other.ancestors.includes(box.id) &&
          box.lines.some((a) => other.lines.some((b) => meet(a, b))),
      );
    })
    .map((box) => box.id);
}

/** Room above and below the letters that a line does not use. */
const LEADING = 0.15;

function wordBoxes(inner: Document, filled: ReadonlySet<string>, width: number, height: number) {
  const view = inner.defaultView!;
  const range = inner.createRange();
  const out: WordBox[] = [];
  for (const el of inner.querySelectorAll<HTMLElement>("[data-rune-id]")) {
    const style = view.getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none") continue;
    const lines: WordBox["lines"] = [];
    const walker = inner.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text) {
      if (node.parentElement?.closest("[data-rune-id]") !== el || !node.data.trim()) continue;
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        if (r.width < 1) continue;
        const trim = r.height * LEADING;
        lines.push({ left: r.left, right: r.right, top: r.top + trim, bottom: r.bottom - trim });
      }
    }
    if (!lines.length) continue;
    const room = { left: 0, top: 0, right: width, bottom: height };
    const ancestors: string[] = [];
    for (let at = el.parentElement; at && at !== inner.body; at = at.parentElement) {
      const id = at.getAttribute("data-rune-id");
      if (id) ancestors.push(id);
      if (view.getComputedStyle(at).overflowX === "visible") continue;
      const r = at.getBoundingClientRect();
      room.left = Math.max(room.left, r.left);
      room.top = Math.max(room.top, r.top);
      room.right = Math.min(room.right, r.right);
      room.bottom = Math.min(room.bottom, r.bottom);
    }
    const id = el.getAttribute("data-rune-id")!;
    out.push({
      id,
      filled: filled.has(id),
      lines,
      ancestors,
      room,
      spills:
        el.scrollHeight > el.clientHeight + SLACK + trimOf(style) ||
        (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + SLACK),
    });
  }
  return out;
}
/** Letters with a tight line height reach out of their box a little without being too long. */
const trimOf = (style: CSSStyleDeclaration) => Number.parseFloat(style.fontSize) * 0.4 || 0;

/** Lays every record out as it will be exported. Slow for many, so it says how far it is. */
export async function checkFit(
  doc: RuneDocument,
  records: readonly number[],
  options: {
    viewportWidth: number;
    signal?: AbortSignal | undefined;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<Problem[]> {
  const { signal } = options;
  const found = new Map<string, Problem>();
  const asked = new Map(
    fieldNodes(doc)
      .map((node) => [node.id, fieldsOf(node)] as const)
      .filter(([, fields]) => fields.length > 0),
  );
  if (!asked.size) return [];
  const say = (nodeId: string, record: number) => {
    const field = asked.get(nodeId)?.join(", ") ?? "";
    const problem = found.get(nodeId) ?? {
      kind: "long" as const,
      field,
      records: [],
      nodeIds: [nodeId],
    };
    if (problem.records.at(-1) !== record) problem.records.push(record);
    found.set(nodeId, problem);
  };
  const resources = await loadResources(doc, outputPages(doc), signal);
  for (const [done, record] of records.entries()) {
    signal?.throwIfAborted();
    options.onProgress?.(done, records.length);
    // One record at a time keeps the ids of the design.
    const one = mergeRecords(doc, [record]);
    const { overset } = compose(one);
    for (const id of overset) {
      const flow = Object.values(doc.flows ?? {}).find((f) => f.boxes.includes(id));
      const head = flow?.boxes[0] ?? id;
      if (asked.has(head)) say(head, record);
    }
    for (const pageId of one.pageOrder) {
      const layout = await layoutPage(one, pageId, resources, options.viewportWidth);
      try {
        // Elements of a parent page are copies, named after the original and the page.
        const suffix = `x${pageId.replace(/[^A-Za-z0-9]/g, "")}`;
        const own = (id: string) => (id.endsWith(suffix) ? id.slice(0, -suffix.length) : id);
        const filled = new Set(pageNodeIds(one, [pageId]).filter((id) => asked.has(own(id))));
        const boxes = wordBoxes(layout.document, filled, layout.width, layout.height);
        for (const id of tooLong(boxes)) say(own(id), record);
      } finally {
        layout.dispose();
      }
    }
  }
  options.onProgress?.(records.length, records.length);
  return [...found.values()];
}

/** Rows as people count them: "2, 5-8 and 12 more". */
export function rowsText(records: readonly number[], most = 6): string {
  const runs: [number, number][] = [];
  for (const record of records) {
    const last = runs.at(-1);
    if (last && last[1] === record - 1) last[1] = record;
    else runs.push([record, record]);
  }
  const shown = runs.slice(0, most);
  const left = runs.slice(most).reduce((sum, [a, b]) => sum + b - a + 1, 0);
  const text = shown.map(([a, b]) => (a === b ? `${a + 1}` : `${a + 1}-${b + 1}`)).join(", ");
  return left ? `${text} and ${left} more` : text;
}

/** "1-3, 7" as positions, everything when empty, null when it makes no sense. */
export function parseRecords(text: string, count: number): number[] | null {
  if (!text.trim()) return Array.from({ length: count }, (_, i) => i);
  const out = new Set<number>();
  for (const part of text.split(",")) {
    const m = /^\s*(\d{1,6})\s*(?:[-–]\s*(\d{1,6}))?\s*$/.exec(part);
    if (!m) return null;
    const from = Number(m[1]);
    const to = Number(m[2] ?? m[1]);
    if (from < 1 || to > count || to < from) return null;
    for (let i = from; i <= to; i++) out.add(i - 1);
  }
  return [...out].sort((a, b) => a - b);
}
