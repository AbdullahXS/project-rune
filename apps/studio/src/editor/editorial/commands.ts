/** Editorial actions. Each is one undo step. */
import { compose, setPreviewRecord } from "@rune/compiler";
import {
  canTake,
  commit,
  createId,
  createTable,
  DATA_LIMITS,
  type DataTable,
  fitColumns,
  flowKind,
  flowOf,
  MAX_FLOW_BOXES,
  type NodeSpec,
  type Operation,
  type RuneDocument,
  roughWidth,
  type Table,
  type TableText,
} from "@rune/document";
import { artboardSection, backgroundToken } from "../../features/projects/artboards.ts";
import { type EditorStore, shownDoc } from "../../store/editor-store.ts";
import { getBridge } from "../bridge.ts";
import { run } from "../commands.ts";
import type { Point, Rect } from "../geometry/rect.ts";
import { freeName, freeSlug } from "../pages/page-commands.ts";
import { pageOf } from "../quality/model.ts";
import { viewArtboard, viewRootId } from "../selection.ts";
import { textSession } from "../text/session.ts";
import { editorialState, oneCell, tableHost, tableOf } from "./state.ts";

const MAX_PAGES = 200;

// ── placing ───────────────────────────────────────────────────────────────────

/** Puts a ready element in the middle of the view, or into the section on a web page. */
function place(store: EditorStore, node: NodeSpec, size: { w: number; h: number }, label: string) {
  const state = store.getState();
  const { doc } = state;
  const root = doc.nodes[viewRootId(state)];
  const artboard = viewArtboard(state);
  const id = createId("n");
  const free = artboard ? root?.children[0] : undefined;
  const spec: NodeSpec = { ...node, id };
  if (artboard) {
    const centre = getBridge(store)?.viewCentre() ?? {
      x: artboard.width / 2,
      y: artboard.height / 2,
    };
    const clamp = (at: number, length: number, room: number) =>
      Math.round(Math.max(0, Math.min(at - length / 2, room - length)));
    spec.style = {
      ...node.style,
      base: {
        ...node.style?.base,
        position: "absolute",
        left: clamp(centre.x, size.w, artboard.width),
        top: clamp(centre.y, size.h, artboard.height),
        width: Math.round(size.w),
      },
    };
  }
  let parentId = free;
  if (!parentId) {
    let at = doc.nodes[state.selection ?? ""];
    while (at && at.type !== "section") at = doc.nodes[at.parentId ?? ""];
    parentId = at?.id ?? root?.children.findLast((c) => doc.nodes[c]?.type === "section");
  }
  const op: Operation = {
    type: "node.insert",
    params: parentId
      ? { parentId, node: spec }
      : { parentId: root?.id, node: { type: "section", children: [spec] } },
  };
  if (!run(store, [op], label)) return null;
  store.getState().select(id);
  return id;
}

const pageRoom = (store: EditorStore) => {
  const artboard = viewArtboard(store.getState());
  return artboard ? Math.max(120, artboard.width * 0.84) : 720;
};

const NUMBER = /^[\s(]*[-+−]?[\p{Sc}]?\s?\d[\d\s.,'’]*\s?(%|[\p{Sc}])?[)\s]*$/u;
/** A first row of words over other rows heads the columns; columns of numbers are set right. */
export function tableFrom(rows: readonly (readonly string[])[], doc: RuneDocument, width: number) {
  const numeric = (rows[0] ?? []).map((_, c) => {
    const cells = rows.slice(1).flatMap((r) => (r[c]?.trim() ? [r[c]] : []));
    return cells.length > 0 && cells.every((v) => NUMBER.test(v));
  });
  const heads = rows.length > 1 && !(rows[0] ?? []).some((v) => NUMBER.test(v));
  const table = createTable(rows, doc.dna, { headerRows: heads ? 1 : 0 });
  const aligned: Table = {
    ...table,
    rows: table.rows.map((row) => ({
      ...row,
      cells: row.cells.map((cell, c) =>
        numeric[c] ? { ...cell, look: { ...cell.look, align: "right" as const } } : cell,
      ),
    })),
  };
  return fitted(aligned, width, (text) => roughWidth(text) * 16);
}

function fitted(table: Table, width: number, measure: (text: string) => number): Table {
  const widths = fitColumns(table, { width, measure });
  return {
    ...table,
    columns: widths.map((w) => ({ width: Math.max(0.01, Math.round(w * 10) / 10) })),
  };
}

export function insertTable(store: EditorStore, rows?: readonly (readonly string[])[]) {
  const { doc } = store.getState();
  const width = pageRoom(store);
  const table = rows
    ? tableFrom(rows, doc, width)
    : createTable(
        Array.from({ length: 4 }, () => ["", "", ""]),
        doc.dna,
      );
  const id = place(
    store,
    {
      type: "frame",
      name: "Table",
      props: { table },
      style: { base: doc.dna.text.body ? { textStyle: { token: "text.body" } } : {} },
    },
    { w: width, h: Math.min(400, table.rows.length * 36) },
    "Insert table",
  );
  if (id && !rows) editorialState(store).setState({ cells: oneCell(id, 0, 0) });
  return id;
}

export function setTable(
  store: EditorStore,
  nodeId: string,
  table: Table,
  label: string,
  group?: string,
) {
  return run(
    store,
    [{ type: "table.set", params: { nodeId, table } }],
    label,
    group && `table:${nodeId}:${group}`,
  );
}

/** Widths that make the table as low as it can be, measured in its own typeface. */
export function fitTable(store: EditorStore, nodeId: string): void {
  const table = tableOf(store.getState().doc, nodeId);
  if (!table) return;
  const css = getBridge(store)?.style(nodeId);
  const size = Number.parseFloat(css?.fontSize ?? "") || 16;
  const width = getBridge(store)?.box(nodeId)?.width || pageRoom(store);
  const pen = document.createElement("canvas").getContext("2d");
  if (pen && css) pen.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
  setTable(
    store,
    nodeId,
    fitted(table, width, (text) =>
      pen && css ? pen.measureText(text).width : roughWidth(text) * size,
    ),
    "Fit columns",
  );
}

/** Lists the text styles that headings of this project use, largest first. */
export function insertContents(store: EditorStore): string | null {
  const { doc } = store.getState();
  const used = new Map<string, number>();
  for (const node of Object.values(doc.nodes)) {
    const token = node.style.base.textStyle?.token;
    if (node.type !== "heading" || !token) continue;
    used.set(token, doc.dna.text[token.replace(/^text\./, "")]?.size ?? 0);
  }
  const body = doc.dna.text.body?.size ?? 16;
  const styles = used.size
    ? [...used].sort((a, b) => b[1] - a[1]).map(([token]) => token)
    : Object.entries(doc.dna.text)
        .filter(([, t]) => t.size > body)
        .sort(([, a], [, b]) => b.size - a.size)
        .map(([key]) => `text.${key}`);
  const look = doc.dna.text.body ? { look: { token: "text.body" } } : {};
  const width = pageRoom(store);
  return place(
    store,
    {
      type: "frame",
      name: "Contents",
      props: {
        contents: {
          levels: (styles.length > 0 ? styles : ["text.body"])
            .slice(0, 3)
            .map((token, i) => ({ style: { token }, ...look, ...(i > 0 && { indent: i * 16 }) })),
          gap: 8,
        },
      },
    } as NodeSpec,
    { w: width, h: 200 },
    "Insert contents",
  );
}

// ── fields ────────────────────────────────────────────────────────────────────

/** Writes a field where the caret is, else at the end of the selected text, else as new text. */
export function insertField(store: EditorStore, field: string): void {
  const words = `{{${field}}}`;
  const { session } = textSession(store).getState();
  if (session) {
    session.insert(words);
    return;
  }
  const { selection } = store.getState();
  const doc = shownDoc(store.getState());
  const id = flowOf(doc, selection ?? "")?.boxes[0] ?? selection;
  const node = doc.nodes[id ?? ""];
  if (node?.type === "image" && !field.startsWith("note:")) {
    run(
      store,
      [{ type: "node.updateProps", params: { nodeId: node.id, props: { field } } }],
      "Picture from data",
    );
    return;
  }
  const key = node?.type === "button" || node?.type === "link" ? labelKey(node) : "text";
  if (node && (node.type === "text" || node.type === "heading" || key !== "text")) {
    const before = String((node.props as Record<string, unknown>)[key] ?? "");
    const next = before
      ? `${before}${/\s$/.test(before) || field.startsWith("note:") ? "" : " "}${words}`
      : words;
    run(
      store,
      [{ type: "node.updateProps", params: { nodeId: node.id, props: { [key]: next } } }],
      "Insert field",
    );
    return;
  }
  place(
    store,
    {
      type: "text",
      props: { text: words },
      style: { base: doc.dna.text.body ? { textStyle: { token: "text.body" } } : {} },
    },
    { w: 240, h: 24 },
    "Insert field",
  );
}
const labelKey = (node: { props: object }) => ("label" in node.props ? "label" : "text");

// ── linked boxes ──────────────────────────────────────────────────────────────

/** Linked text needs boxes of a fixed size: one that grows would never be full. */
function fixSize(store: EditorStore, doc: RuneDocument, id: string): Operation[] {
  const node = doc.nodes[id]!;
  const { base } = node.style;
  const page = doc.pages[pageOf(doc, id) ?? ""];
  const box = getBridge(store)?.box(id);
  const set: Record<string, number> = {};
  if (typeof base.width !== "number") set.width = Math.round(box?.width ?? 240);
  if (typeof base.height !== "number") {
    const room = (page?.artboard?.height ?? 900) - (typeof base.top === "number" ? base.top : 0);
    set.height = Math.round(Math.max(24, Math.min(box?.height ?? room, room)));
  }
  return Object.keys(set).length > 0
    ? [{ type: "node.updateStyle", params: { nodeId: id, target: "base", set } }]
    : [];
}

const emptyBox = (kind: "text" | "table", id: string, rect: Rect): NodeSpec => ({
  id,
  type: kind === "text" ? "text" : "frame",
  ...(kind === "text" ? { props: { text: "" } } : { name: "Table" }),
  style: {
    base: {
      position: "absolute",
      left: Math.round(rect.x),
      top: Math.round(rect.y),
      width: Math.round(rect.w),
      height: Math.round(rect.h),
    },
  },
});

/** The kind of flow an element belongs to or could begin. */
export function kindOf(doc: RuneDocument, id: string | null): "text" | "table" | null {
  const head = flowOf(doc, id ?? "")?.boxes[0] ?? id ?? "";
  return flowKind(doc.nodes[head]);
}
/** Only a sheet has boxes of a fixed size. */
export const canLink = (doc: RuneDocument, id: string | null): boolean => {
  const page = id ? doc.pages[pageOf(doc, id) ?? ""] : undefined;
  return Boolean(kindOf(doc, id) && page?.artboard && page.role !== "parent");
};
export const takes = (doc: RuneDocument, fromId: string, toId: string): boolean => {
  const kind = kindOf(doc, fromId);
  const own = flowOf(doc, toId);
  return Boolean(
    kind &&
      fromId !== toId &&
      canTake(doc.nodes[toId], kind) &&
      canLink(doc, fromId) &&
      doc.pages[pageOf(doc, toId) ?? ""]?.artboard &&
      (!own || (own !== flowOf(doc, fromId) && own.boxes[0] === toId)),
  );
};

export function linkBox(store: EditorStore, fromId: string, toId: string): boolean {
  const { doc } = store.getState();
  const ok = run(
    store,
    [
      ...fixSize(store, doc, fromId),
      ...fixSize(store, doc, toId),
      { type: "flow.link", params: { fromId, toId } },
    ],
    "Link text",
  );
  if (ok) store.getState().select(toId);
  return ok;
}

/** A new box on a page, dragged out or as large as the one before it, linked after `fromId`. */
export function linkNewBox(
  store: EditorStore,
  fromId: string,
  pageId: string,
  at: Point,
  size?: { w: number; h: number },
): boolean {
  const { doc } = store.getState();
  const page = doc.pages[pageId];
  const kind = kindOf(doc, fromId);
  const section = doc.nodes[page?.rootId ?? ""]?.children[0];
  if (!page?.artboard || !kind || !section) return false;
  const fix = fixSize(store, doc, fromId);
  const { base } = doc.nodes[fromId]!.style;
  const own = { ...base, ...(fix[0]?.params as { set?: object } | undefined)?.set };
  const px = (value: unknown, or: number) => (typeof value === "number" ? value : or);
  const { width, height } = page.artboard;
  const rect: Rect = {
    ...at,
    w: size?.w ?? Math.min(px(own.width, 240), Math.max(24, width - at.x)),
    h: size?.h ?? Math.max(24, Math.min(px(own.height, 240), height - at.y)),
  };
  const id = createId("n");
  const ok = run(
    store,
    [
      ...fix,
      { type: "node.insert", params: { parentId: section, node: emptyBox(kind, id, rect) } },
      { type: "flow.link", params: { fromId, toId: id } },
    ],
    "Link text",
  );
  if (ok) {
    if (store.getState().activePageId !== pageId) store.getState().setActivePage(pageId);
    store.getState().select(id);
  }
  return ok;
}

/** The next box beside or below the last one, for the keyboard. */
export function addBox(store: EditorStore, id: string): boolean {
  const { doc } = store.getState();
  const lastId = flowOf(doc, id)?.boxes.at(-1) ?? id;
  const pageId = pageOf(doc, lastId);
  const page = doc.pages[pageId ?? ""];
  const { base } = doc.nodes[lastId]!.style;
  if (!pageId || !page?.artboard) return false;
  const num = (value: unknown) => (typeof value === "number" ? value : 0);
  const width = num(base.width) || 240;
  const right = num(base.left) + width + 24;
  const beside = right + width <= page.artboard.width;
  const at = beside
    ? { x: right, y: num(base.top) }
    : { x: Math.min(num(base.left) + 24, page.artboard.width - 24), y: num(base.top) + 24 };
  return linkNewBox(store, lastId, pageId, at);
}

export function unlinkBox(store: EditorStore, nodeId: string): void {
  run(store, [{ type: "flow.unlink", params: { nodeId } }], "Unlink");
}

/** Operations that add `count` pages after the last box, each with one more box like it. */
function pageOps(
  store: EditorStore,
  doc: RuneDocument,
  lastId: string,
  ids: readonly { page: string; root: string; box: string; section: string }[],
): Operation[] {
  const pageId = pageOf(doc, lastId)!;
  const page = doc.pages[pageId]!;
  const kind = kindOf(doc, lastId)!;
  const fix = fixSize(store, doc, lastId);
  const base = {
    ...doc.nodes[lastId]!.style.base,
    ...(fix[0]?.params as { set?: object } | undefined)?.set,
  } as Record<string, unknown>;
  const num = (value: unknown) => (typeof value === "number" ? value : 0);
  const rect = { x: num(base.left), y: num(base.top), w: num(base.width), h: num(base.height) };
  const at = doc.pageOrder.indexOf(pageId) + 1;
  const stem = page.name.replace(/\s+\d+$/, "") || "Page";
  let names = doc;
  let before = lastId;
  const ops: Operation[] = [...fix];
  for (const [i, own] of ids.entries()) {
    const name = freeName(names, stem.slice(0, 110));
    const slug = freeSlug(names, name);
    names = { ...names, pages: { ...names.pages, [own.page]: { ...page, name, slug } } };
    const section = artboardSection(own.root, page.artboard!, backgroundToken(doc));
    const node = { ...(section.params as { node: NodeSpec }).node, id: own.section };
    ops.push(
      {
        type: "page.add",
        params: {
          pageId: own.page,
          rootId: own.root,
          name,
          slug,
          artboard: page.artboard,
          index: at + i,
        },
      },
      { ...section, params: { ...(section.params as object), node } },
      ...(page.parent || page.baseline
        ? [
            {
              type: "page.layout",
              params: {
                pageId: own.page,
                ...(page.parent && { parent: page.parent.pageId }),
                ...(page.baseline && { baseline: page.baseline }),
              },
            },
          ]
        : []),
      {
        type: "node.insert",
        params: { parentId: own.section, node: emptyBox(kind, own.box, rect) },
      },
      { type: "flow.link", params: { fromId: before, toId: own.box } },
    );
    before = own.box;
  }
  return ops;
}

export type FitResult = { added: number; fits: boolean };

/** Adds as many pages as the text or table still needs, in one step. */
export function addPagesToFit(store: EditorStore, nodeId: string): FitResult {
  const { doc } = store.getState();
  const none = { added: 0, fits: false };
  if (!canLink(doc, nodeId)) return none;
  const flow = flowOf(doc, nodeId);
  const lastId = flow?.boxes.at(-1) ?? nodeId;
  const headId = flow?.boxes[0] ?? nodeId;
  const head = doc.nodes[headId]!;
  const most = Math.min(
    MAX_PAGES - doc.pageOrder.length,
    MAX_FLOW_BOXES - (flow?.boxes.length ?? 1),
  );
  const ids: Parameters<typeof pageOps>[3][number][] = [];
  const need = (count: number) => {
    while (ids.length < count) {
      ids.push({
        page: createId("p"),
        root: createId("n"),
        section: createId("n"),
        box: createId("n"),
      });
    }
    return ids.slice(0, count);
  };
  const length =
    head.type === "text" ? head.props.text.length : (tableOf(doc, headId)?.rows.length ?? 0);
  let ops: Operation[] = [];
  let count = 0;
  let fits = false;
  // Guess from what one box takes, look, and correct: a few rounds instead of one per page.
  for (let next = Math.min(1, most); next > count; ) {
    count = next;
    const trialOps = pageOps(store, doc, lastId, need(count));
    const trial = commit(doc, trialOps, { actor: "user", ids: createId });
    if (!trial.ok) return none;
    ops = trialOps;
    const { parts } = compose(trial.doc);
    const boxes = need(count).map((own) => parts.get(own.box));
    const end = boxes.at(-1)?.to ?? 0;
    fits = !boxes.at(-1)?.overset;
    if (fits) {
      const used = boxes.filter((p) => p && p.to > p.from).length;
      if (used < count) {
        count = used;
        ops = used > 0 ? pageOps(store, doc, lastId, need(used)) : [];
      }
      break;
    }
    const each = (end - (boxes[0]?.from ?? 0)) / count;
    if (!(each > 0)) return none;
    next = Math.min(most, count + Math.max(1, Math.ceil((length - end) / each)));
  }
  if (count === 0 || !run(store, ops, "Add pages")) return none;
  return { added: count, fits };
}

// ── parent pages ──────────────────────────────────────────────────────────────

/** A parent page of the same size with a page number, followed by `pageIds`. */
export function newParentPage(store: EditorStore, pageIds: readonly string[]): string | null {
  const { doc, activePageId } = store.getState();
  const like = doc.pages[pageIds[0] ?? activePageId];
  const pageId = createId("p");
  const rootId = createId("n");
  const sectionId = createId("n");
  const name = freeName(doc, "Parent");
  const ops: Operation[] = [
    {
      type: "page.add",
      params: {
        pageId,
        rootId,
        name,
        slug: freeSlug(doc, name),
        ...(like?.artboard && { artboard: like.artboard }),
      },
    },
  ];
  const small = doc.dna.text.caption ? "caption" : doc.dna.text.small ? "small" : "body";
  const number: NodeSpec = {
    type: "text",
    name: "Page number",
    props: { text: "{{page}}" },
    style: {
      base: {
        ...(doc.dna.text[small] && { textStyle: { token: `text.${small}` } }),
        textAlign: "center",
      },
    },
  };
  if (like?.artboard) {
    const { width, height } = like.artboard;
    const section = artboardSection(rootId, like.artboard, backgroundToken(doc));
    const line = Math.round((doc.dna.text[small]?.size ?? 16) * 1.5);
    const inset = Math.round(Math.min(width, height) * 0.05);
    ops.push(
      {
        ...section,
        params: {
          ...(section.params as object),
          node: { ...(section.params as { node: NodeSpec }).node, id: sectionId },
        },
      },
      {
        type: "node.insert",
        params: {
          parentId: sectionId,
          node: {
            ...number,
            style: {
              base: {
                ...number.style?.base,
                position: "absolute",
                left: inset,
                top: height - inset - line,
                width: width - inset * 2,
              },
            },
          },
        },
      },
    );
  } else {
    ops.push({
      type: "node.insert",
      params: {
        parentId: rootId,
        node: {
          id: sectionId,
          type: "section",
          props: { tag: "footer" },
          style: { base: { paddingTop: 24, paddingBottom: 24 } },
          children: [number],
        },
      },
    });
  }
  ops.push({ type: "page.layout", params: { pageId, role: "parent" } });
  for (const id of pageIds) {
    if (doc.pages[id]?.role !== "parent") {
      ops.push({ type: "page.layout", params: { pageId: id, parent: pageId } });
    }
  }
  return run(store, ops, "New parent page") ? pageId : null;
}

// ── data ──────────────────────────────────────────────────────────────────────

/** Records from a table whose first row names the columns. Null without any record. */
export function dataFrom(table: TableText, name: string): { data: DataTable; cut: boolean } | null {
  const [head, ...rest] = table.rows;
  if (!head || rest.length === 0) return null;
  const names = new Set<string>();
  const width = Math.min(DATA_LIMITS.columns, head.length);
  const columns = head.slice(0, width).map((raw, i) => {
    const base =
      raw
        .replace(/[{}\n]/g, " ")
        .trim()
        .slice(0, 90) || `Column ${i + 1}`;
    let own = base;
    for (let n = 2; names.has(own.toLowerCase()); n++) own = `${base} ${n}`;
    names.add(own.toLowerCase());
    return own;
  });
  return {
    data: {
      name: name.slice(0, 200),
      columns,
      rows: rest
        .slice(0, DATA_LIMITS.rows)
        .map((row) => columns.map((_, c) => (row[c] ?? "").slice(0, DATA_LIMITS.cell))),
    },
    cut: table.cut || rest.length > DATA_LIMITS.rows || head.length > width,
  };
}

export function setData(store: EditorStore, data: DataTable | null): boolean {
  setPreviewRecord(null);
  return run(store, [{ type: "data.set", params: { data } }], data ? "Import data" : "Remove data");
}

/** A double-click on a cell opens it. True when there was one. */
export function openCell(store: EditorStore, id: string, target: EventTarget | null): boolean {
  const host = tableHost(store.getState().doc, id);
  const at = (target as Element | null)?.closest?.("[data-cell]")?.getAttribute("data-cell");
  if (!host || !at) return false;
  const [row = 0, column = 0] = at.split(":").map(Number);
  store.getState().select(id);
  editorialState(store).setState({ cells: oneCell(host, row, column) });
  return true;
}
