/**
 * Editorial features as an ordinary document. Parent pages, linked boxes, tables, page numbers,
 * footnotes and contents are stored briefly; this writes them out as elements every renderer
 * knows. All outputs and the canvas read the result, so none of them can disagree.
 */
import {
  applyOverride,
  baselineOf,
  FLOW_TEXT_KEYS,
  type Flow,
  normalizeRuns,
  outputPages,
  type Page,
  pageLabels,
  parentChain,
  type RuneDocument,
  type RuneNode,
  type StyleProps,
  type Table,
  type TextRun,
} from "@rune/document";
import { firstStrong, hasRtl } from "@rune/graphics";
import { inheritedDirection } from "../direction.ts";
import { initialNode } from "../interactive/live.ts";
import {
  type Band,
  bandsOf,
  freeStrip,
  Places,
  type Rect,
  SCREEN_SIZES,
  type ScreenSize,
  standsInWay,
} from "./around.ts";
import {
  fillFields,
  fillHref,
  formatValue,
  hasFields,
  type Lookup,
  noteOf,
  type OffsetMap,
  pictureFinder,
  recordLookup,
} from "./fields.ts";
import { type Made, madeOf, withMade } from "./made.ts";
import {
  advancesOf,
  firstBaseline,
  innerBox,
  measureRows,
  measuresChanged,
  measureVersion,
  px,
  typeSize,
} from "./measure.ts";
import type { SetLine } from "./paragraph.ts";
import { breakRows, generated, tableNodes } from "./table.ts";
import { LEAST, type SetParagraph, Typesetter, WIDTH_KEYS } from "./typeset.ts";

/** Which part of a text or table a linked box shows. */
export interface FlowPart {
  flowId: string;
  /** Offsets into the words typed in the first box, or rows of the table. */
  from: number;
  to: number;
  /** Something is left over after the last box. */
  overset: boolean;
}
export interface Composition {
  doc: RuneDocument;
  parts: ReadonlyMap<string, FlowPart>;
  /** Last boxes of flows whose text or table does not fit. */
  overset: ReadonlySet<string>;
}

type TextNode = Extract<RuneNode, { type: "text" }>;
/** A page made for one record of the project's data (see merge.ts). */
type RecordPage = Page & { record?: number };

let previewRecord: number | null = null;
/** The record the canvas and exports show, or none to see the names of the columns. */
export function setPreviewRecord(row: number | null): void {
  if (row === previewRecord) return;
  previewRecord = row;
  measuresChanged();
}
export const getPreviewRecord = (): number | null => previewRecord;

const NOTHING: Pick<Composition, "parts" | "overset"> = { parts: new Map(), overset: new Set() };
const cache = new WeakMap<RuneDocument, { version: number; composition: Composition }>();
const finished = new WeakMap<RuneDocument, Composition>();
/** The nodes made last time. Those that come out the same keep their identity. */
let previous: Record<string, RuneNode> = {};

export function compose(source: RuneDocument): Composition {
  const own = finished.get(source);
  if (own) return own;
  const version = measureVersion();
  const hit = cache.get(source);
  if (hit?.version === version) return hit.composition;
  const composition = isEditorial(source)
    ? new Composer(source).run()
    : { doc: source, ...NOTHING };
  cache.set(source, { version, composition });
  if (composition.doc !== source) {
    finished.set(composition.doc, composition);
    previous = composition.doc.nodes;
  }
  return composition;
}
/** For a changed copy of a composed document, so that it is not composed a second time. */
export function keepComposition(copy: RuneDocument, composed: RuneDocument): RuneDocument {
  const own = finished.get(composed);
  if (own) finished.set(copy, { ...own, doc: copy });
  return copy;
}
export const composeDocument = (source: RuneDocument): RuneDocument => compose(source).doc;

const special = new WeakMap<RuneNode, boolean>();
function isSpecial(node: RuneNode): boolean {
  let answer = special.get(node);
  if (answer === undefined) {
    const { props } = node as { props: Record<string, unknown> };
    answer =
      Boolean(props.table || props.contents || props.onGrid || props.field) ||
      props.hyphenate !== undefined ||
      hasFields(props.text as string | undefined) ||
      hasFields(props.label as string | undefined) ||
      hasFields(props.href as string | undefined) ||
      hasFields(node.a11y?.alt);
    special.set(node, answer);
  }
  return answer;
}

function isEditorial(doc: RuneDocument): boolean {
  if (doc.flows) return true;
  if (Object.values(doc.pages).some((p) => p.role || p.parent)) return true;
  return Object.values(doc.nodes).some((node) => isSpecial(node) || standsInWay(node));
}

type Filled = { text: string; runs: TextRun[] | undefined };
type Note = { at: number; number: number; text: string };
/** Where the next box goes on, with the lines already set when it is as wide as the last. */
interface Place {
  from: number;
  rest: { width: number; paragraph: SetParagraph } | null;
}
interface Part {
  /** Null leaves the breaking to the browser, where the width is not known. */
  lines: SetLine[] | null;
  to: number;
  next: Place | null;
  height: number;
}
const REST = { lines: null, next: null, height: 0 };

/** How the lines of a box are set. */
interface Setting {
  /** The text goes on in another box where this one is full. */
  linked: boolean;
  hyphenate: boolean | undefined;
  grid: boolean;
  /** What is in the way, in the box of the words. */
  rects: readonly Rect[];
  /** Paragraphs that nothing touches are broken as a whole, not as a browser does. */
  whole: boolean;
}
/** Values of `alignContent` that leave the first line at the top. */
const STARTS = new Set<StyleProps["alignContent"]>([
  undefined,
  "flex-start",
  "stretch",
  "space-between",
]);
/** What is in the way of a box on each screen size. */
type InWay = Record<ScreenSize, Rect[]>;
/** What decides, beside the pictures, where lines break and how high they are. */
const LINE_KEYS = [
  ...WIDTH_KEYS,
  "width",
  "height",
  "lineHeight",
  "textAlign",
  "paragraphSpacing",
  "textColumns",
  "columnGap",
  "gap",
  "paddingLeft",
  "paddingRight",
  "borderStyle",
  "borderWidth",
  "whiteSpace",
] as const;

const round = (v: number) => Math.round(v * 100) / 100;
const withFixed = (box: TextNode, known: TextNode, fixed: ("width" | "height")[]): TextNode => {
  const base = { ...box.style.base };
  for (const key of fixed) base[key] = known.style.base[key]!;
  return withMade({ ...box, style: { ...box.style, base } }, { fixed });
};
/** The line gives way to something. */
const gives = (l: SetLine) => Boolean(l.left || l.right || l.above);
const firstLine = (text: string) => (text.split("\n").find((l) => l.trim()) ?? "").trim();
const NOTE_MARK = /\{\{note:[^{}\n]*\}\}/g;

class Composer {
  private readonly nodes: Record<string, RuneNode>;
  private readonly parts = new Map<string, FlowPart>();
  private readonly overset = new Set<string>();
  private readonly flows = new Map<string, Flow>();
  private readonly labels: ReturnType<typeof pageLabels>;
  private readonly order: string[];
  private readonly pageOf = new Map<string, string>();
  private readonly lookups = new Map<string, Lookup>();
  private readonly headings = new Map<string, string>();
  private readonly findPicture: (name: string) => string | undefined;
  private readonly source: RuneDocument;
  private noteCount = 0;
  private readonly places: Places;
  /** Elements that text runs around, by the page or component they are in. */
  private readonly inWay = new Map<string, string[]>();

  constructor(source: RuneDocument) {
    this.source = source;
    this.nodes = { ...source.nodes };
    this.labels = pageLabels(source);
    this.order = outputPages(source);
    for (const flow of Object.values(source.flows ?? {})) {
      for (const id of flow.boxes) this.flows.set(id, flow);
    }
    this.findPicture = pictureFinder(source);
    this.places = new Places(source, this.nodes);
  }

  run(): Composition {
    const { source } = this;
    this.findHeadings();
    const parents = Object.keys(source.pages).filter((id) => !this.order.includes(id));
    for (const pageId of [...this.order, ...parents]) this.followParents(pageId);
    // Every page is entered first: a flow may run back to an earlier one.
    const trees = [...this.order, ...parents].map((pageId) => {
      const ids = this.tree(source.pages[pageId]!.rootId);
      for (const id of ids) this.pageOf.set(id, pageId);
      this.findInWay(pageId, source.pages[pageId]!.rootId);
      return { pageId, ids };
    });
    for (const { pageId, ids } of trees) for (const id of ids) this.element(id, pageId);
    this.contents(trees);
    for (const { id, rootId } of Object.values(source.components ?? {})) {
      this.findInWay(id, rootId);
      if (this.inWay.has(id)) for (const node of this.tree(rootId)) this.inComponent(node, id);
    }

    const pages = Object.fromEntries(
      Object.entries(source.pages).map(([id, page]) => {
        const { parent: _parent, ...rest } = page;
        return [id, page.parent ? rest : page];
      }),
    );
    const { flows: _flows, ...rest } = source;
    const doc = { ...rest, pages, pageOrder: this.order, nodes: this.nodes } as RuneDocument;
    return { doc, parts: this.parts, overset: this.overset };
  }

  /** The document as far as it is composed, for measuring. */
  private get draft(): RuneDocument {
    return { ...this.source, nodes: this.nodes };
  }

  private put(node: RuneNode): void {
    const old = previous[node.id];
    this.nodes[node.id] = old && JSON.stringify(old) === JSON.stringify(node) ? old : node;
  }

  private tree(rootId: string): string[] {
    const out: string[] = [];
    const visit = (id: string, depth: number) => {
      const node = this.nodes[id];
      if (!node || depth > 100) return;
      out.push(id);
      for (const child of node.children) visit(child, depth + 1);
    };
    visit(rootId, 0);
    return out;
  }

  // ── parent pages ────────────────────────────────────────────────────────────

  private followParents(pageId: string): void {
    const { source } = this;
    const page = source.pages[pageId]!;
    const chain = parentChain(source, pageId).reverse();
    if (chain.length === 0) return;
    const root = source.nodes[page.rootId];
    if (!root) return;
    const overrides = page.parent?.overrides ?? {};
    const suffix = `x${pageId.replace(/[^A-Za-z0-9]/g, "")}`;
    const copy = (id: string, parentId: string): string | null => {
      const from = source.nodes[id];
      if (!from) return null;
      const node = applyOverride(from, overrides[id]);
      if (node.hidden) return null;
      const own = `${id}${suffix}`;
      this.put(
        withMade(
          {
            ...node,
            id: own,
            parentId,
            children: node.children.flatMap((child) => copy(child, own) ?? []),
          } as RuneNode,
          { generated: true },
        ),
      );
      return own;
    };
    const sectionsOf = (id: string) =>
      (source.nodes[source.pages[id]?.rootId ?? ""]?.children ?? []).flatMap((child) => {
        const node = source.nodes[child];
        return node && !node.hidden ? [node] : [];
      });

    if (!page.artboard) {
      const before: string[] = [];
      const after: string[] = [];
      for (const id of chain) {
        for (const section of sectionsOf(id)) {
          const made = copy(section.id, root.id);
          const last = section.type === "section" && section.props.tag === "footer";
          if (made) (last ? after : before).push(made);
        }
      }
      this.put({ ...root, children: [...before, ...root.children, ...after] } as RuneNode);
      return;
    }
    const sheet = sectionsOf(pageId).find((n) => n.type === "section");
    if (!sheet) return;
    const sections = chain.flatMap(sectionsOf);
    const shared = sections
      .flatMap((s) => (s.type === "section" ? s.children : [s.id]))
      .flatMap((id) => copy(id, sheet.id) ?? []);
    const next = { ...sheet, children: [...shared, ...sheet.children] } as RuneNode;
    // A page left plain shows the paper of its parent.
    if (this.isPlain(sheet)) {
      const paper = sections.findLast((s) => !this.isPlain(s));
      if (paper) {
        const base: Record<string, unknown> = { ...sheet.style.base };
        for (const [key, value] of Object.entries(paper.style.base)) {
          if (key.startsWith("background")) base[key] = value;
        }
        next.style = { ...sheet.style, base: base as StyleProps };
      }
    }
    this.put(next);
  }

  private isPlain(node: RuneNode): boolean {
    const keys = Object.keys(node.style.base).filter((key) => key.startsWith("background"));
    if (keys.length === 0) return true;
    const color = node.style.base.backgroundColor;
    const bg = Object.entries(this.source.dna.color).find(([, c]) => c.role === "bg")?.[0];
    return keys.length === 1 && typeof color === "object" && color.token === `color.${bg ?? ""}`;
  }

  // ── fields ──────────────────────────────────────────────────────────────────

  private findHeadings(): void {
    const { source } = this;
    let last = "";
    for (const pageId of this.order) {
      const found = this.sorted(
        pageId,
        this.tree(source.pages[pageId]!.rootId).filter(
          (id) => source.nodes[id]?.type === "heading" && !source.nodes[id]?.hidden,
        ),
      );
      const node = source.nodes[found[0] ?? ""];
      const own = node?.type === "heading" ? node.props.text : "";
      const latest = source.nodes[found.at(-1) ?? ""];
      this.headings.set(pageId, firstLine(own.replace(NOTE_MARK, "")) || last);
      if (latest?.type === "heading") {
        last = firstLine(latest.props.text.replace(NOTE_MARK, "")) || last;
      }
    }
  }

  /** Reading order: from the top on a sheet, where elements lie in the order they were drawn. */
  private sorted(pageId: string, ids: string[]): string[] {
    if (!this.source.pages[pageId]?.artboard) return ids;
    const at = new Map(ids.map((id) => [id, this.place(id)]));
    return [...ids].sort((a, b) => {
      const [p, q] = [at.get(a), at.get(b)];
      return p && q ? p.top - q.top || p.left - q.left : 0;
    });
  }

  /** Where an element lies on its sheet, or null when the browser decides. */
  private place(id: string): { top: number; left: number } | null {
    let top = 0;
    let left = 0;
    for (let node = this.nodes[id]; node; node = this.nodes[node.parentId ?? ""]) {
      if (node.type === "section" || node.type === "root") return { top, left };
      const s = node.style.base;
      const y = px(this.source, s.top);
      const x = px(this.source, s.left);
      if (s.position !== "absolute" || y === null || x === null) return null;
      top += y;
      left += x;
      const parent = this.nodes[node.parentId ?? ""];
      if (parent && parent.type !== "section") {
        // Children are placed from inside the border.
        const p = parent.style.base;
        if (p.borderStyle && p.borderStyle !== "none") {
          top += p.borderTopWidth ?? p.borderWidth ?? 0;
          left += p.borderLeftWidth ?? p.borderWidth ?? 0;
        }
      }
    }
    return null;
  }

  private lookup(pageId: string): Lookup {
    let own = this.lookups.get(pageId);
    if (own) return own;
    const { source } = this;
    const { record } = source.pages[pageId] as RecordPage;
    const value = recordLookup(source.data, record ?? previewRecord);
    const currency = source.languages?.list.find((l) => l.lang === source.meta.lang)?.currency;
    const label = this.labels.get(pageId)?.number ?? "#";
    const count =
      record === undefined
        ? this.order.length
        : this.order.filter((id) => (source.pages[id] as RecordPage).record === record).length;
    own = (name) => {
      if (name === "page") return label;
      if (name === "pages") return this.labels.has(pageId) ? String(count) : "#";
      if (name === "heading") return this.headings.get(pageId) ?? "";
      return value(name) ?? formatValue(name, source.meta.lang, currency, value);
    };
    this.lookups.set(pageId, own);
    return own;
  }

  private element(id: string, pageId: string): void {
    const node = this.nodes[id];
    if (!node) return;
    const flow = this.flows.get(id);
    if (flow && flow.boxes[0] !== id) return;
    if (node.type === "frame" && node.props.table) {
      this.table(node, pageId, flow);
      return;
    }
    if ((node.type === "text" && (flow || isSpecial(node))) || this.wayOf(node, pageId)) {
      this.story(node as TextNode, pageId, flow);
      return;
    }
    if (!isSpecial(node)) return;
    const lookup = this.lookup(pageId);
    const props: Record<string, unknown> = { ...node.props };
    const next = { ...node, props } as unknown as RuneNode;
    if (node.type === "heading") {
      const filled = fillFields(node.props.text, node.props.runs, (name) =>
        noteOf(name) ? "" : lookup(name),
      );
      props.text = filled.text;
      if (filled.runs) props.runs = filled.runs;
      else delete props.runs;
      delete props.onGrid;
      this.put(node.props.onGrid ? this.onGrid(next, pageId) : next);
      return;
    }
    for (const key of ["text", "label"] as const) {
      const text = props[key];
      if (typeof text === "string") props[key] = fillFields(text, undefined, lookup).text;
    }
    if (typeof props.href === "string") props.href = fillHref(props.href, lookup);
    if (node.type === "image" && node.props.field) {
      const assetId = this.findPicture(lookup(node.props.field)?.toString() ?? "");
      if (assetId) props.assetId = assetId;
      delete props.field;
    }
    if (node.a11y?.alt && hasFields(node.a11y.alt)) {
      next.a11y = { ...node.a11y, alt: fillFields(node.a11y.alt, undefined, lookup).text };
    }
    this.put(next);
  }

  // ── baseline grid ───────────────────────────────────────────────────────────

  /** Line height in whole steps of the grid, and the first line moved down onto it. */
  private onGrid(node: RuneNode, pageId: string): RuneNode {
    const grid = baselineOf(this.source, pageId);
    if (!grid || (node.type !== "text" && node.type !== "heading")) return node;
    const { size, line } = typeSize(this.source, node);
    const height = Math.max(1, Math.ceil(line / grid.step - 0.02)) * grid.step;
    const { base } = node.style;
    const gap = Math.round(((base.paragraphSpacing ?? 0) * size) / grid.step) * grid.step;
    const set = withMade(
      {
        ...node,
        style: {
          ...node.style,
          base: {
            ...base,
            lineHeight: height / size,
            ...(base.paragraphSpacing !== undefined && { paragraphSpacing: gap / size }),
          },
        },
      } as RuneNode,
      { classes: [...(madeOf(node)?.classes ?? []), "rg"] },
    );
    const place = this.place(node.id);
    const box = innerBox(this.source, set);
    if (!place) return set;
    const sample = { ...set, props: { text: "x" } } as RuneNode;
    const first = place.top + box.top + firstBaseline(this.source, sample);
    const down = (((grid.start - first) % grid.step) + grid.step) % grid.step;
    // A baseline already on the grid must not jump a whole step for a rounding error.
    const move = grid.step - down < 0.05 ? 0 : down;
    const padding = (px(this.source, base.paddingTop) ?? 0) + move;
    return {
      ...set,
      style: { ...set.style, base: { ...set.style.base, paddingTop: round(padding) } },
    } as RuneNode;
  }

  // ── text ────────────────────────────────────────────────────────────────────

  private story(head: TextNode, pageId: string, flow: Flow | undefined): void {
    const lookup = this.lookup(pageId);
    const notes: { at: number; number: number; text: string }[] = [];
    // A heading runs around a picture like any text, but has no notes.
    const heading = (head as RuneNode).type === "heading";
    const filled = fillFields(head.props.text, head.props.runs, (name) => {
      const note = noteOf(name);
      if (!note) return lookup(name);
      if (heading) return "";
      const number = ++this.noteCount;
      notes.push({ at: 0, number, text: note });
      return { text: String(number), format: { script: "super", href: `#note-${number}` } };
    });
    // The marks are found again by their links, which nothing else can have made.
    const byLink = new Map(notes.map((n) => [`#note-${n.number}`, n]));
    for (const run of filled.runs ?? []) {
      const note = run.href ? byLink.get(run.href) : undefined;
      if (note) note.at = run.start;
    }
    const { onGrid, hyphenate, ...props } = head.props;
    const boxes = flow?.boxes ?? [head.id];
    // Lines are set here where the box has a fixed width: always in linked boxes, and in a
    // single one when it was asked for.
    const sets = Boolean(flow) || hyphenate !== undefined || notes.length > 0;
    let at: Place = { from: 0, rest: null };
    for (const [i, id] of boxes.entries()) {
      const own = this.nodes[id] as TextNode | undefined;
      if (own?.type !== head.type) continue;
      const last = i === boxes.length - 1;
      const ownPage = this.pageOf.get(id) ?? pageId;
      let box = { ...own, props: { ...props, text: "" } } as TextNode;
      delete box.props.runs;
      if (onGrid) box = this.onGrid(box, ownPage) as TextNode;
      const way = this.wayOf(box, ownPage, filled.text);
      const setting: Setting = {
        linked: Boolean(flow),
        hyphenate: sets ? hyphenate : false,
        grid: Boolean(onGrid),
        rects: way?.base ?? [],
        whole: sets,
      };
      const sized = setting.rects.length > 0 ? this.sized(box, filled, setting) : null;
      const known = sized?.known ?? box;
      const inner = innerBox(this.source, known);
      let part: Part =
        (sets || sized) && at.from < filled.text.length
          ? this.fill(known, filled, at, inner, notes, setting)
          : { ...REST, to: filled.text.length };
      if (part.lines?.some(gives)) {
        if (sized && sized.fixed.length > 0) box = withFixed(box, known, sized.fixed);
      } else if (!sets) {
        // Nothing is in the way after all: the lines stay the browser's.
        part = { ...REST, to: filled.text.length };
      }
      const shown = notes.filter((n) => n.at >= at.from && n.at < part.to);
      const around = way ? this.around(box, filled, at.from, part, way, setting) : undefined;
      this.slice(box, filled, at.from, part.to, part.lines, Boolean(flow), around);
      if (shown.length > 0) this.footnotes(id, shown, inner, part.height);
      const next = part.next ?? { from: filled.text.length, rest: null };
      if (flow) {
        const overset = last && part.next !== null;
        this.parts.set(id, {
          flowId: flow.id,
          from: filled.map.toRaw(at.from),
          to: filled.map.toRaw(part.to),
          overset,
        });
        if (overset) this.overset.add(id);
      }
      at = next;
    }
  }

  /** The lines that go into one box, with room kept for the notes they call. */
  private fill(
    box: TextNode,
    story: Filled,
    at: Place,
    inner: ReturnType<typeof innerBox>,
    notes: readonly Note[],
    { linked, hyphenate, grid, rects, whole }: Setting,
  ): Part {
    if (inner.width === null) return { ...REST, to: story.text.length };
    const s = box.style.base;
    const { size, line: step } = typeSize(this.source, box);
    const columns = Math.max(1, s.textColumns ?? 1);
    const between = px(this.source, s.columnGap ?? s.gap) ?? size;
    const indent = box.props.list && s.paddingLeft === undefined ? size * 1.5 : 0;
    const width = Math.max(1, (inner.width - between * (columns - 1)) / columns - indent);
    const spacing = (s.paragraphSpacing ?? 0) * size;
    const setter = new Typesetter(this.source, box, hyphenate, rects.length > 0);
    const tall = inner.height !== null ? inner.height + 0.5 : Number.POSITIVE_INFINITY;
    const room = linked ? tall : Number.POSITIVE_INFINITY;
    const rtl = rects.length > 0 && this.isRtl(box, story.text);
    /** What is in the way, as the column that is being filled sees it. */
    const inColumn = () => {
      const from =
        ((rtl ? columns - column : column - 1) * ((inner.width ?? 0) + between)) / columns;
      const x = from + (rtl ? 0 : indent);
      return rects.map((r) => ({ ...r, left: r.left - x, right: r.right - x }));
    };

    const waiting = notes.filter((n) => n.at >= at.from);
    const lines: SetLine[] = [];
    let column = 1;
    let used = 0;
    let taken = 0;
    let total = 0;
    let from = at.from;
    let rest = at.rest?.width === width ? at.rest.paragraph : null;
    let way = inColumn();
    fill: for (;;) {
      let paragraph = rest ?? setter.set(story, from, width);
      rest = null;
      if (way.length > 0) {
        const top = used + (used > 0 ? spacing : 0);
        const height = paragraph.lines.reduce((sum, l) => sum + (grid ? step : l.height), 0);
        const free = freeStrip(way, top, height, width, width, rtl);
        if (!whole || !free) {
          const lines = { width, rects: way, top, rtl, step: grid ? step : undefined };
          paragraph = setter.around(story, from, lines);
        }
      }
      const own = paragraph.lines;
      const inside = from > 0 && story.text[from - 1] !== "\n";
      const before = { lines: lines.length, used, column, taken, total };
      for (let i = 0; i < own.length; i++) {
        const line = own[i]!;
        const height = grid ? step + (line.above ?? 0) : line.height;
        const gap = i === 0 && used > 0 ? spacing : 0;
        let held = taken;
        while (waiting[0] && waiting[0].at < line.end) {
          held +=
            this.noteHeight(box, waiting[0], inner.width) + (held === 0 ? this.noteEdge(box) : 0);
          waiting.shift();
        }
        const foot = rects.length > 0 ? tall : room;
        if (used + gap + height > foot - held && column < columns && used > 0) {
          column++;
          used = 0;
          if (rects.length > 0) {
            // The next column has other pictures in its way.
            way = inColumn();
            taken = held;
            from = line.start;
            continue fill;
          }
        }
        const above = used === 0 ? 0 : gap;
        // At least one line goes into every box that is higher than a line.
        if (used + above + height > room - held && (lines.length > 0 || height > room)) {
          let kept = i;
          // Not a single line of a paragraph alone at the foot of a box or the head of the next.
          if (own.length >= 4 && !inside) {
            if (own.length - kept === 1 && kept >= 3) kept--;
            if (kept === 1 && before.lines > 0) kept = 0;
          }
          lines.length = before.lines + kept;
          const cut = own[kept]!.start;
          const typed = kept === 0 && cut > at.from;
          return {
            lines,
            to: typed ? cut - 1 : cut,
            next: {
              from: cut,
              rest:
                rects.length > 0
                  ? null
                  : { width, paragraph: { ...paragraph, start: cut, lines: own.slice(kept) } },
            },
            height: total,
          };
        }
        taken = held;
        used += above + height;
        total += above + height;
        lines.push(line);
      }
      if (paragraph.end >= story.text.length) break;
      from = paragraph.end + 1;
    }
    return { lines, to: story.text.length, next: null, height: total / columns };
  }

  // ── text around pictures (ADR-0053) ─────────────────────────────────────────

  private findInWay(treeId: string, rootId: string): void {
    const found: string[] = [];
    const visit = (id: string, depth: number) => {
      const node = this.nodes[id];
      // One that shows only later is not there when the page opens.
      if (!node || depth > 100 || initialNode(this.source, node).hidden) return;
      if (standsInWay(node)) found.push(id);
      for (const child of node.children) visit(child, depth + 1);
    };
    visit(rootId, 0);
    if (found.length > 0) this.inWay.set(treeId, found);
  }

  /** What is in the way of a text, or null when nothing is on any screen size. */
  private wayOf(node: RuneNode, treeId: string, words?: string): InWay | null {
    const ids = this.inWay.get(treeId);
    if (!ids || node.hidden || (node.type !== "text" && node.type !== "heading")) return null;
    const linked = this.flows.has(node.id);
    const at = (size: ScreenSize) => {
      const seen = ids.flatMap((id) => this.places.seenFrom(node.id, id, size) ?? []);
      if (seen.length === 0) return [];
      const style = this.places.textStyle(node, size);
      if (style.whiteSpace === "nowrap" || style.whiteSpace?.startsWith("pre")) return [];
      const { width, height } = this.places.box(node, size);
      // Words in the middle or at the foot of their box move when their lines change.
      if (height !== null && !STARTS.has(style.alignContent)) return [];
      const box = { ...node, style: { base: style } } as RuneNode;
      const { top, left } = innerBox(this.source, box);
      return seen.flatMap(({ near, own }) => {
        // Words that lie on a picture as a whole are its caption, not text that has to give way.
        const bottom = height ?? (words !== undefined ? this.naturalHeight(box, words) : null);
        const on = width !== null && own.left <= 0 && own.right >= width && own.top <= 0;
        if (!linked && on && bottom !== null && own.bottom >= bottom) return [];
        if (near.right <= left || near.bottom <= top) return [];
        if (width !== null && near.left >= width) return [];
        if (height !== null && near.top >= height) return [];
        return {
          left: near.left - left,
          right: near.right - left,
          top: near.top - top,
          bottom: near.bottom - top,
        };
      });
    };
    const way = { base: at("base"), tablet: at("tablet"), mobile: at("mobile") };
    return SCREEN_SIZES.some((size) => way[size].length > 0) ? way : null;
  }

  private naturalHeight(box: RuneNode, text: string): number {
    const inner = innerBox(this.source, box);
    const width = inner.width ?? Number.POSITIVE_INFINITY;
    const setter = new Typesetter(this.source, box, false, true);
    return inner.top + inner.bottom + setter.height({ text, runs: undefined }, width);
  }

  private isRtl(box: RuneNode, text: string): boolean {
    const setting = box.style.base.direction ?? inheritedDirection({ nodes: this.nodes }, box);
    return (setting === "ltr" || setting === "rtl" ? setting : firstStrong(text)) === "rtl";
  }

  /**
   * The box with the size its lines are set in, as far as it is known, and what of that has to be
   * written out. A text without a width is as wide as its longest paragraph, up to the edge of its
   * parent; columns without a height end level.
   */
  private sized(box: TextNode, story: Filled, setting: Setting) {
    const { left, width, height } = this.places.box(box, "base");
    const base = this.places.textStyle(box, "base");
    const known = { ...box, style: { ...box.style, base } } as TextNode;
    const fixed: ("width" | "height")[] = [];
    if (width === null) {
      const parent = this.places.inside(box.parentId, "base").width;
      if (base.width !== undefined || parent === null) return { known, fixed };
      const probe = { ...known, style: { base: { ...base, width: 1000 } } } as TextNode;
      const edges = 1000 - innerBox(this.source, probe).width!;
      const limit = px(this.source, base.maxWidth) ?? parent;
      const most = Math.max(1, Math.min(limit, parent - (left ?? 0)) - edges);
      const setter = new Typesetter(this.source, known, setting.hyphenate, true);
      // A little more, because the browser rounds the widths of words by itself.
      base.width = Math.min(most, Math.ceil(setter.widest(story, most)) + 1) + edges;
      fixed.push("width");
    }
    if (height === null && base.height === undefined && (base.textColumns ?? 1) > 1) {
      const { line } = typeSize(this.source, known);
      const inner = innerBox(this.source, known);
      const fill = (tall: number | null, linked: boolean) =>
        this.fill(known, story, { from: 0, rest: null }, { ...inner, height: tall }, [], {
          ...setting,
          linked,
        });
      const start = Math.ceil(fill(null, false).height / line) * line;
      for (let i = 0; i < 400; i++) {
        const own = start + i * line;
        if (fill(own, true).next) continue;
        base.height = Math.ceil(own) + inner.top + inner.bottom;
        fixed.push("height");
        break;
      }
    }
    return { known, fixed };
  }

  /** What the stylesheet has to hold free where the lines of the large screen do not apply. */
  private around(
    box: TextNode,
    story: Filled,
    from: number,
    part: Part,
    way: InWay,
    setting: Setting,
    /** Also on a large screen: these words are shown with others in their place. */
    everywhere = false,
  ): Made["around"] {
    const key = (size: ScreenSize) => {
      const style = this.places.textStyle(box, size);
      return JSON.stringify([way[size], LINE_KEYS.map((k) => style[k] ?? null)]);
    };
    const words = this.cutOut(box, story, from, part.to).props;
    const bands = (size: ScreenSize): Band[] => {
      const style = this.places.textStyle(box, size);
      const { width } = this.places.box(box, size);
      // Columns cannot be held free by a stylesheet.
      if (way[size].length === 0 || width === null || (style.textColumns ?? 1) > 1) return [];
      const own = { ...box, style: { base: style } } as TextNode;
      const inner = innerBox(this.source, own);
      const told = { text: words.text, runs: words.runs };
      const start: Place = { from: 0, rest: null };
      const set = this.fill(own, told, start, { ...inner, height: null }, [], {
        ...setting,
        linked: false,
        hyphenate: false,
        rects: way[size],
        whole: false,
      });
      if (!set.lines?.some(gives)) return [];
      const { size: type, line } = typeSize(this.source, own);
      const indent = box.props.list && style.paddingLeft === undefined ? type * 1.5 : 0;
      const room = inner.width! - indent;
      const rtl = this.isRtl(own, words.text);
      const rects = way[size].map((r) => {
        const x = rtl ? 0 : indent;
        return { ...r, left: r.left - x, right: r.right - x };
      });
      // One line more than counted, for a browser that breaks a line earlier. What is held free
      // makes the box higher, so it ends with the words and not with the picture.
      const end = Math.min(inner.height ?? Number.POSITIVE_INFINITY, set.height + line);
      return bandsOf(rects, end, room, Math.min(room, type * LEAST), rtl);
    };
    const out: Partial<Record<ScreenSize, Band[]>> = {};
    if (everywhere) out.base = bands("base");
    const [base, tablet, mobile] = [key("base"), key("tablet"), key("mobile")];
    if (tablet !== base) out.tablet = bands("tablet");
    if (mobile !== tablet || out.tablet) out.mobile = bands("mobile");
    const used = Object.values(out).some((b) => b.length > 0);
    // Lines of the browser need nothing where nothing is in the way.
    return used || (part.lines && (out.tablet || out.mobile)) ? out : undefined;
  }

  /** Every instance may say something else, so a component's texts keep the browser's lines. */
  private inComponent(id: string, componentId: string): void {
    const node = this.nodes[id] as TextNode | undefined;
    if (!node || madeOf(node)) return;
    const way = this.wayOf(node, componentId, node.props.text);
    if (!way) return;
    const story: Filled = { text: node.props.text, runs: node.props.runs };
    const around = this.around(
      node,
      story,
      0,
      { ...REST, to: story.text.length },
      way,
      { linked: false, hyphenate: false, grid: false, rects: [], whole: false },
      true,
    );
    if (around) this.put(withMade(node, { around }));
  }

  private cutOut(box: TextNode, story: Filled, from: number, to: number): TextNode {
    const text = story.text.slice(from, to);
    const runs = normalizeRuns(
      text,
      story.runs
        ?.filter((r) => r.end > from && r.start < to)
        .map((r) => ({ ...r, start: Math.max(0, r.start - from), end: r.end - from })),
    );
    return { ...box, props: { ...box.props, text, ...(runs.length > 0 && { runs }) } };
  }

  private slice(
    box: TextNode,
    story: Filled,
    from: number,
    to: number,
    lines: readonly SetLine[] | null,
    linked: boolean,
    around?: Made["around"],
  ): void {
    const node = this.cutOut(box, story, from, to);
    const classes = [...(madeOf(node)?.classes ?? [])];
    const attrs: Record<string, string> = {};
    if (linked) {
      // A box that goes on with a paragraph runs the way that paragraph began.
      if (from > 0 && story.text[from - 1] !== "\n" && hasRtl(story.text)) {
        const setting = box.style.base.direction ?? inheritedDirection({ nodes: this.nodes }, box);
        const began = story.text.lastIndexOf("\n", from - 1) + 1;
        if (setting !== "ltr" && setting !== "rtl") {
          attrs.dir = firstStrong(story.text.slice(began)) ?? "ltr";
        }
      }
      classes.push("rf");
      const before = story.text.slice(0, from);
      if (box.props.list && from > 0) {
        if (!before.endsWith("\n")) classes.push("rf-i");
        if (box.props.list === "number") attrs.start = String(before.split("\n").length);
      }
    } else if (lines && (box.style.base.textColumns ?? 1) > 1 && lines.some(gives)) {
      // The columns were filled one after the other, not evenly.
      classes.push("rf");
    }
    this.put(
      withMade(node, {
        ...(classes.length > 0 && { classes }),
        ...(Object.keys(attrs).length > 0 && { attrs }),
        ...(lines && {
          lines: lines.map(({ start, end, hyphen, spacing, left, right, above }) => ({
            start: start - from,
            end: end - from,
            hyphen,
            spacing,
            ...(left && { left: round(left) }),
            ...(right && { right: round(right) }),
            ...(above && { above: round(above) }),
          })),
        }),
        ...(around && { around }),
      }),
    );
  }

  // ── footnotes ───────────────────────────────────────────────────────────────

  private noteStyle(box: TextNode): StyleProps {
    const style: Record<string, unknown> = {};
    for (const key of FLOW_TEXT_KEYS) {
      if (key === "color" || key.startsWith("font") || key === "textStyle" || key === "direction") {
        if (box.style.base[key] !== undefined) style[key] = box.style.base[key];
      }
    }
    const { size } = typeSize(this.source, box);
    return { ...style, fontSize: round(size * 0.8), lineHeight: 1.3 } as StyleProps;
  }
  private noteNode(box: TextNode, note: { number: number; text: string }, parentId: string) {
    const number = String(note.number);
    const text = `${number} ${note.text}`;
    return generated(
      "text",
      `${parentId}${number}`,
      parentId,
      {
        text,
        runs: [{ start: 0, end: number.length, script: "super" }],
      },
      this.noteStyle(box),
      { attrs: { id: `note-${number}` } },
    );
  }
  /** The lines of a note, which never holds a line break of its own. */
  private setNote(node: RuneNode, width: number): SetParagraph {
    const { text, runs } = (node as TextNode).props;
    return new Typesetter(this.source, node, undefined).set({ text, runs }, 0, width);
  }
  private noteHeight(box: TextNode, note: { number: number; text: string }, width: number) {
    const { lines } = this.setNote(this.noteNode(box, note, `${box.id}f`), width);
    return lines.reduce((sum, l) => sum + l.height, 0);
  }
  /** The rule above the notes and the room around it. */
  private noteEdge(box: TextNode): number {
    return Math.round(typeSize(this.source, box).size * 0.8) + 1;
  }

  private footnotes(
    id: string,
    notes: readonly { number: number; text: string }[],
    inner: ReturnType<typeof innerBox>,
    textHeight: number,
  ): void {
    const box = this.nodes[id] as TextNode;
    const parent = this.nodes[box.parentId ?? ""];
    if (!parent) return;
    const frameId = `${id}f`;
    const nodes = notes.map((note) => {
      const node = this.noteNode(box, note, frameId);
      if (inner.width === null) return node;
      const lines = this.setNote(node, inner.width).lines.map(({ height: _, ...line }) => line);
      return withMade(node, { lines });
    });
    const s = box.style.base;
    const edge = this.noteEdge(box);
    const above = Math.floor((edge - 1) / 2);
    const style: Record<string, unknown> = {
      borderTopWidth: 1,
      borderTopStyle: "solid",
      paddingTop: edge - 1 - above,
      ...(s.color && { borderTopColor: s.color }),
    };
    const top = px(this.source, s.top);
    const left = px(this.source, s.left);
    if (s.position === "absolute" && top !== null && left !== null && inner.width !== null) {
      const heights = notes.map((note) => this.noteHeight(box, note, inner.width!));
      const height = heights.reduce((a, b) => a + b, edge - above);
      style.position = "absolute";
      style.left = left + inner.left;
      style.width = inner.width;
      style.top = round(
        inner.height === null
          ? top + inner.top + textHeight + above
          : top + inner.top + inner.height - height,
      );
    } else style.marginTop = above;
    this.put(
      generated(
        "frame",
        frameId,
        parent.id,
        { tag: "aside" },
        style as StyleProps,
        {
          attrs: { role: "doc-footnote" },
        },
        nodes.map((n) => n.id),
      ),
    );
    for (const node of nodes) this.put(node);
    const at = parent.children.indexOf(id) + 1;
    this.put({
      ...parent,
      children: [...parent.children.slice(0, at), frameId, ...parent.children.slice(at)],
    } as RuneNode);
  }

  // ── tables ──────────────────────────────────────────────────────────────────

  private table(
    host: Extract<RuneNode, { type: "frame" }>,
    pageId: string,
    flow: Flow | undefined,
  ): void {
    const table = this.fillTable(host.props.table!, pageId);
    const { size } = typeSize(this.source, host);
    const boxes = flow?.boxes ?? [host.id];
    const header = Math.min(table.headerRows ?? 0, table.rows.length);
    const place = (id: string, part?: { from: number; to: number }) => {
      const own = this.nodes[id];
      if (own?.type !== "frame") return;
      const nodes = cachedTable(table, id, size, part);
      for (const node of nodes) this.nodes[node.id] = node;
      const { table: _table, ...props } = own.props;
      const look: Record<string, unknown> = {};
      if (id !== host.id) {
        for (const key of FLOW_TEXT_KEYS) {
          if (host.style.base[key] !== undefined) look[key] = host.style.base[key];
        }
      }
      this.put({
        ...own,
        props,
        children: [nodes[0]!.id],
        style: { ...own.style, base: { ...own.style.base, ...look } },
      } as RuneNode);
    };
    if (!flow) {
      place(host.id);
      return;
    }

    const heights = new Map<number, number[]>();
    const breaks = breakRows(table);
    let from = header;
    for (const [i, id] of boxes.entries()) {
      const own = this.nodes[id];
      if (!own) continue;
      const last = i === boxes.length - 1;
      const inner = innerBox(this.source, own);
      let to = table.rows.length;
      if (inner.width !== null && inner.height !== null && from < table.rows.length) {
        const { width } = inner;
        let rows = heights.get(width);
        if (!rows) {
          rows = this.rowHeights(table, host, size, width);
          heights.set(width, rows);
        }
        let left = inner.height - rows.slice(0, header).reduce((a, b) => a + b, 0);
        to = from;
        for (let r = from; r < table.rows.length; ) {
          let end = r + 1;
          while (end < table.rows.length && !breaks[end]) end++;
          const block = rows.slice(r, end).reduce((a, b) => a + b, 0);
          // A row taller than a whole box is shown anyway, or nothing after it would ever be.
          if (block > left + 0.5 && !(r === from && !last)) break;
          left -= block;
          r = end;
          to = end;
        }
      }
      if (from < table.rows.length || i === 0) place(id, { from, to });
      const overset = last && to < table.rows.length;
      this.parts.set(id, { flowId: flow.id, from, to, overset });
      if (overset) this.overset.add(id);
      from = to;
    }
  }

  private rowHeights(table: Table, host: RuneNode, size: number, width: number): number[] {
    const key = `${measureVersion()}:${width}:${size}:${JSON.stringify(host.style.base)}`;
    const known = rowCache.get(table);
    if (known?.key === key && known.dna === this.source.dna) return known.rows;
    const nodes = tableNodes(table, host.id, size);
    const draft = this.draft;
    draft.nodes = {
      ...this.nodes,
      [host.id]: { ...host, children: [nodes[0]!.id] } as RuneNode,
      ...Object.fromEntries(nodes.map((n) => [n.id, n])),
    };
    // Measuring renders it, which must not start composing again.
    finished.set(draft, { doc: draft, ...NOTHING });
    const rows = measureRows(draft, nodes[0]!.id, width);
    rowCache.set(table, { key, dna: this.source.dna, rows });
    return rows;
  }

  private fillTable(table: Table, pageId: string): Table {
    if (!tableHasFields(table)) return table;
    const lookup = this.lookup(pageId);
    return {
      ...table,
      rows: table.rows.map((row) => ({
        ...row,
        cells: row.cells.map((cell) => {
          if (!hasFields(cell.text)) return cell;
          const { runs: _runs, ...rest } = cell;
          const filled = fillFields(cell.text, cell.runs, lookup);
          return { ...rest, text: filled.text, ...(filled.runs && { runs: filled.runs }) };
        }),
      })),
    };
  }

  // ── contents ────────────────────────────────────────────────────────────────

  private contents(trees: readonly { pageId: string; ids: string[] }[]): void {
    const { source } = this;
    const lists = trees.flatMap(({ ids }) =>
      ids.filter((id) => {
        const node = this.nodes[id];
        return node?.type === "frame" && node.props.contents;
      }),
    );
    if (lists.length === 0) return;
    const byStyle = new Map<string, { id: string; pageId: string; text: string }[]>();
    for (const pageId of this.order) {
      const ids = this.tree(source.pages[pageId]!.rootId).filter((id) => {
        const node = this.nodes[id];
        if ((node?.type !== "text" && node?.type !== "heading") || node.hidden) return false;
        const flow = this.flows.get(id);
        return (
          !madeOf(node)?.generated && node.style.base.textStyle && (!flow || flow.boxes[0] === id)
        );
      });
      for (const [i, id] of this.sorted(pageId, ids).entries()) {
        const raw = source.nodes[id] as TextNode;
        const text = firstLine(
          fillFields(raw.props.text.replace(NOTE_MARK, ""), undefined, this.lookup(pageId)).text,
        );
        const { token } = raw.style.base.textStyle!;
        if (!text) continue;
        const list = byStyle.get(token) ?? [];
        list.push({ id, pageId, text: text.slice(0, 200) });
        byStyle.set(token, list);
        this.reading.set(id, this.order.indexOf(pageId) * 100000 + i);
      }
    }
    for (const listId of lists) this.contentsList(listId, byStyle);
  }
  private readonly reading = new Map<string, number>();

  private contentsList(
    listId: string,
    byStyle: ReadonlyMap<string, { id: string; pageId: string; text: string }[]>,
  ): void {
    const host = this.nodes[listId];
    if (host?.type !== "frame" || !host.props.contents) return;
    const { contents, ...props } = host.props;
    const entries = contents.levels
      .flatMap((level) => (byStyle.get(level.style.token) ?? []).map((entry) => ({ level, entry })))
      .sort((a, b) => this.reading.get(a.entry.id)! - this.reading.get(b.entry.id)!)
      .slice(0, 2000);
    const navId = `${listId}c`;
    const nodes: RuneNode[] = [];
    const rows = entries.map(({ level, entry }, i) => {
      const id = `${navId}${i}`;
      const target = this.nodes[entry.id]!;
      const anchor = target.anchor ?? `at-${entry.id}`;
      if (!target.anchor) this.put({ ...target, anchor } as RuneNode);
      const look: StyleProps = {
        ...(level.look && { textStyle: level.look }),
        ...(contents.color && { color: contents.color }),
      };
      const parts = [
        generated(
          "text",
          `${id}t`,
          id,
          {
            text: entry.text,
            runs: [
              {
                start: 0,
                end: entry.text.length,
                href: `/${slugOf(this.source, entry.pageId)}#${anchor}`,
              },
            ],
          },
          look,
        ),
        ...(contents.numbers === false
          ? []
          : [
              generated(
                "frame",
                `${id}l`,
                id,
                {},
                {
                  flexGrow: 1,
                  minWidth: 12,
                  ...((contents.leader ?? "dots") !== "none" && {
                    borderBottomWidth: 1,
                    borderBottomStyle: contents.leader === "line" ? "solid" : "dotted",
                    ...(contents.color && { borderBottomColor: contents.color }),
                  }),
                },
              ),
              generated(
                "text",
                `${id}n`,
                id,
                {
                  text: this.labels.get(entry.pageId)?.number ?? "",
                },
                look,
              ),
            ]),
      ];
      nodes.push(
        generated(
          "frame",
          id,
          navId,
          {},
          {
            display: "flex",
            alignItems: "baseline",
            gap: 6,
            ...(level.indent && { paddingLeft: level.indent }),
            ...(i > 0 && contents.gap && { marginTop: contents.gap }),
          } as StyleProps,
          {},
          parts.map((p) => p.id),
        ),
        ...parts,
      );
      return id;
    });
    const nav: Omit<Made, "generated"> = { attrs: { "aria-label": "Contents" } };
    for (const node of [
      generated("frame", navId, listId, { tag: "nav" }, {}, nav, rows),
      ...nodes,
    ]) {
      this.put(node);
    }
    this.put({ ...host, props, children: [navId] } as RuneNode);
  }
}

const slugOf = (doc: RuneDocument, pageId: string) => doc.pages[pageId]?.slug ?? "";

const rowCache = new WeakMap<Table, { key: string; dna: RuneDocument["dna"]; rows: number[] }>();
const tableCache = new WeakMap<Table, Map<string, RuneNode[]>>();
function cachedTable(
  table: Table,
  hostId: string,
  size: number,
  part: { from: number; to: number } | undefined,
): RuneNode[] {
  let parts = tableCache.get(table);
  if (!parts) {
    parts = new Map();
    tableCache.set(table, parts);
  }
  const key = `${hostId}:${size}:${part?.from ?? ""}:${part?.to ?? ""}`;
  let nodes = parts.get(key);
  if (!nodes) {
    if (parts.size > 200) parts.clear();
    nodes = tableNodes(table, hostId, size, part);
    parts.set(key, nodes);
  }
  return nodes;
}
const fieldTables = new WeakMap<Table, boolean>();
function tableHasFields(table: Table): boolean {
  let answer = fieldTables.get(table);
  if (answer === undefined) {
    answer = table.rows.some((row) => row.cells.some((cell) => hasFields(cell.text)));
    fieldTables.set(table, answer);
  }
  return answer;
}
