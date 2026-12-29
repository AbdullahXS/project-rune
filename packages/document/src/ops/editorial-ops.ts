import { z } from "zod";
import { applyOverride } from "../components.ts";
import {
  appendText,
  canTake,
  copyFlows,
  flowKind,
  flowOf,
  releaseBoxes,
  shareTextStyle,
} from "../editorial/flows.ts";
import { outputPages, parentChain } from "../editorial/pages.ts";
import {
  BaselineGridSchema,
  DataTableSchema,
  FlowIdSchema,
  MAX_FLOW_BOXES,
  PageNumberingSchema,
  ParentOverrideSchema,
} from "../schema/editorial.ts";
import type { Languages } from "../schema/languages.ts";
import type { RuneNode } from "../schema/nodes.ts";
import { NodeIdSchema, PageIdSchema } from "../schema/primitives.ts";
import { TableSchema } from "../schema/table.ts";
import { MAX_TEXT } from "../schema/text.ts";
import { cloneSubtree } from "./clone.ts";
import {
  ALL_ACTORS,
  asDoc,
  assertEditable,
  assertFlowsEditable,
  assertInstancesFit,
  assertPlace,
  assertValidNode,
  type DocDraft,
  defineOp,
  getNode,
  type OpContext,
  OpError,
  plainCopy,
  subtreeIds,
} from "./core.ts";
import { dropOverlay } from "./interaction-ops.ts";
import { detachWords, moveCellWords } from "./language-ops.ts";

const getPage = (draft: DocDraft, id: string) => {
  const page = Object.hasOwn(draft.pages, id) ? draft.pages[id] : undefined;
  if (!page) throw new OpError("NOT_FOUND", `Page ${id} does not exist`);
  return page;
};

const pageOfNode = (draft: DocDraft, id: string) => {
  let node = getNode(draft, id);
  while (node.parentId !== null) node = getNode(draft, node.parentId);
  return Object.values(draft.pages).find((p) => p.rootId === node.id);
};

// ── parent pages ──────────────────────────────────────────────────────────────

export const pageLayout = defineOp({
  type: "page.layout",
  summary:
    "Make a page a parent page or an ordinary one, choose the parent page it follows, where page numbers begin and its baseline grid (null clears).",
  params: z.strictObject({
    pageId: PageIdSchema,
    role: z.literal("parent").nullable().optional(),
    parent: PageIdSchema.nullable().optional(),
    numbering: PageNumberingSchema.nullable().optional(),
    baseline: BaselineGridSchema.nullable().optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const page = getPage(draft, p.pageId);
    if (p.role === "parent") {
      page.role = "parent";
      // What a page lends to others cannot open over them as well.
      if (page.overlay) {
        delete page.overlay;
        dropOverlay(draft, page.id);
      }
      if (outputPages(asDoc(draft)).every((id) => draft.pages[id]?.overlay)) {
        throw new OpError("INVALID_TARGET", "A project needs a page that is not a parent page");
      }
      for (const id of subtreeIds(draft, page.rootId)) {
        if (flowOf(draft, id)) {
          throw new OpError("INVALID_TARGET", "A page with linked boxes cannot be a parent page");
        }
      }
    } else if (p.role === null && page.role) {
      if (Object.values(draft.pages).some((other) => other.parent?.pageId === page.id)) {
        throw new OpError("IN_USE", `Other pages follow "${page.name}"`);
      }
      delete page.role;
    }
    if (p.parent === null) delete page.parent;
    else if (p.parent !== undefined && p.parent !== page.parent?.pageId) {
      if (getPage(draft, p.parent).role !== "parent") {
        throw new OpError("INVALID_TARGET", "Only a parent page can be followed");
      }
      if (p.parent === page.id || parentChain(asDoc(draft), p.parent).includes(page.id)) {
        throw new OpError("INVALID_TARGET", "A page cannot be its own parent");
      }
      page.parent = { pageId: p.parent };
    }
    if (p.numbering === null) delete page.numbering;
    else if (p.numbering !== undefined) page.numbering = { ...p.numbering };
    if (p.baseline === null) delete page.baseline;
    else if (p.baseline !== undefined) page.baseline = { ...p.baseline };
  },
});

/** The element of a parent page as the page's own chain of parents holds it. */
function followed(draft: DocDraft, pageId: string, nodeId: string) {
  const from = pageOfNode(draft, nodeId);
  if (!from || !parentChain(asDoc(draft), pageId).includes(from.id)) {
    throw new OpError("INVALID_TARGET", "This element is not on a parent of the page");
  }
  return from;
}

export const pageOverride = defineOp({
  type: "page.override",
  summary:
    "Change the text, link, picture or visibility of one parent-page element on one page only; null follows the parent again.",
  params: z.strictObject({
    pageId: PageIdSchema,
    nodeId: NodeIdSchema,
    set: ParentOverrideSchema.nullable(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const page = getPage(draft, p.pageId);
    if (!page.parent) throw new OpError("INVALID_TARGET", "The page has no parent page");
    if (p.set === null) {
      delete page.parent.overrides?.[p.nodeId];
    } else {
      followed(draft, page.id, p.nodeId);
      if (p.set.assetId && !Object.hasOwn(draft.assets, p.set.assetId)) {
        throw new OpError("NOT_FOUND", `Asset ${p.set.assetId} does not exist`);
      }
      page.parent.overrides ??= {};
      page.parent.overrides[p.nodeId] = { ...page.parent.overrides[p.nodeId], ...p.set };
    }
    if (page.parent.overrides && Object.keys(page.parent.overrides).length === 0) {
      delete page.parent.overrides;
    }
  },
});

export const pageLocalise = defineOp({
  type: "page.localise",
  summary:
    "Turn a parent-page element into the page's own, free to move and restyle. The parent's stays hidden there.",
  params: z.strictObject({
    pageId: PageIdSchema,
    nodeId: NodeIdSchema,
    newId: NodeIdSchema.optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const page = getPage(draft, p.pageId);
    if (!page.parent) throw new OpError("INVALID_TARGET", "The page has no parent page");
    const from = followed(draft, page.id, p.nodeId);
    const root = getNode(draft, page.rootId);
    // On a sheet the elements inside the section are shared; on a web page whole sections are.
    const section = page.artboard
      ? root.children.map((id) => getNode(draft, id)).find((n) => n.type === "section")
      : root;
    if (!section) throw new OpError("INVALID_TARGET", "The page has no section to put it in");
    assertEditable(draft, section.id, ctx);
    let unit = getNode(draft, p.nodeId);
    for (;;) {
      if (unit.parentId === null) {
        throw new OpError("INVALID_TARGET", "Choose an element of the parent page");
      }
      const above = getNode(draft, unit.parentId);
      if (page.artboard ? above.type === "section" : above.id === from.rootId) break;
      unit = above;
    }
    assertPlace(draft, section.id, unit);
    const overrides = plainCopy(page.parent.overrides ?? {});
    const copies = new Map<string, string>();
    const copyId = cloneSubtree(draft, unit.id, section.id, ctx, {
      rootId: p.newId,
      edit(copy, originalId) {
        copies.set(originalId, copy.id);
        const next = applyOverride(copy, overrides[originalId]);
        copy.props = next.props;
        if (next.hidden) copy.hidden = true;
        else delete copy.hidden;
      },
    });
    delete getNode(draft, copyId).hidden;
    section.children.unshift(copyId);
    const said = Object.entries(overrides).filter(([, o]) => o.text !== undefined);
    const words = (l: Languages, lang: string) => l.pages?.[lang]?.[page.id]?.parts;
    detachWords(draft, words, copies, new Set(said.map(([id]) => id)));
    page.parent.overrides ??= {};
    for (const id of subtreeIds(draft, unit.id)) delete page.parent.overrides[id];
    page.parent.overrides[unit.id] = { hidden: true };
    for (const id of subtreeIds(draft, copyId)) assertValidNode(draft, getNode(draft, id));
    assertInstancesFit(draft, subtreeIds(draft, copyId));
  },
});

/** Before a page goes: nothing may follow it any more, and one real page has to stay. */
export function releasePage(draft: DocDraft, pageId: string, ctx: OpContext): void {
  const inside = subtreeIds(draft, getPage(draft, pageId).rootId);
  assertFlowsEditable(draft, inside, ctx);
  releaseBoxes(draft, inside);
  if (draft.pages[pageId]?.role === "parent") {
    const parent = draft.pages[pageId].parent?.pageId;
    for (const page of Object.values(draft.pages)) {
      if (page.parent?.pageId !== pageId) continue;
      if (parent) page.parent = { ...page.parent, pageId: parent };
      else delete page.parent;
    }
  } else if (outputPages(asDoc(draft)).length <= 1) {
    throw new OpError("INVALID_TARGET", "Cannot delete the last page");
  }
}

/** Parents that were deleted since are forgotten by the pages that name them. */
export function tidyParents(draft: DocDraft): void {
  for (const page of Object.values(draft.pages)) {
    if (page.parent && draft.pages[page.parent.pageId]?.role !== "parent") delete page.parent;
  }
}

/** Gives a copied tree the links its original has within itself. */
export function copyLinks(draft: DocDraft, from: string, to: string, ctx: OpContext): void {
  if (!draft.flows) return;
  const originals = subtreeIds(draft, from);
  const copies = subtreeIds(draft, to);
  copyFlows(draft, new Map(originals.map((id, i) => [id, copies[i]!])), () => ctx.ids("w"));
}

// ── linked boxes ──────────────────────────────────────────────────────────────

export const flowLink = defineOp({
  type: "flow.link",
  summary:
    "Let the text or table of one box run on into another. Text the second box already has follows after it.",
  params: z.strictObject({
    fromId: NodeIdSchema,
    toId: NodeIdSchema,
    flowId: FlowIdSchema.optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    if (p.fromId === p.toId) throw new OpError("INVALID_TARGET", "A box cannot follow itself");
    const from = getNode(draft, p.fromId);
    const to = getNode(draft, p.toId);
    for (const node of [from, to]) {
      assertEditable(draft, node.id, ctx);
      const page = pageOfNode(draft, node.id);
      if (!page) throw new OpError("INVALID_TARGET", "Boxes in a component cannot be linked");
      if (page.role) throw new OpError("INVALID_TARGET", "Boxes on a parent page cannot be linked");
    }
    assertFlowsEditable(draft, [from.id, to.id], ctx);
    const flow = flowOf(draft, from.id);
    const head = flow ? getNode(draft, flow.boxes[0]!) : from;
    const kind = flowKind(head as RuneNode);
    if (!kind) throw new OpError("INVALID_TARGET", "Only text and tables can be linked");
    const other = flowOf(draft, to.id);
    if (other && (other === flow || other.boxes[0] !== to.id)) {
      throw new OpError("CONFLICT", "This box is linked already");
    }
    if (!canTake(to as RuneNode, kind) || (to.type === "frame" && to.props.table)) {
      throw new OpError("INVALID_TARGET", `This element cannot take the linked ${kind}`);
    }
    if (head.type === "text" && to.type === "text") {
      const joined = appendText(head.props, to.props);
      if (joined.text.length > MAX_TEXT) {
        throw new OpError("LIMIT", `Linked text can have ${MAX_TEXT} characters`);
      }
      head.props.text = joined.text;
      if (joined.runs.length > 0) head.props.runs = joined.runs;
      else delete head.props.runs;
      to.props.text = "";
      delete to.props.runs;
      for (const id of other?.boxes ?? [to.id]) {
        shareTextStyle(head as RuneNode, getNode(draft, id) as RuneNode);
      }
    }
    const next = other ? [...other.boxes] : [to.id];
    if ((flow?.boxes.length ?? 1) + next.length > MAX_FLOW_BOXES) {
      throw new OpError("LIMIT", `At most ${MAX_FLOW_BOXES} boxes can be linked`);
    }
    if (other) delete draft.flows![other.id];
    draft.flows ??= {};
    if (flow) {
      flow.boxes.splice(flow.boxes.indexOf(from.id) + 1, 0, ...next);
      return;
    }
    const id = p.flowId ?? ctx.ids("w");
    if (Object.hasOwn(draft.flows, id)) throw new OpError("CONFLICT", `Flow ${id} exists`);
    draft.flows[id] = { id, boxes: [from.id, ...next] };
  },
});

export const flowUnlink = defineOp({
  type: "flow.unlink",
  summary:
    "Take a box out of its flow; the text closes up. With `rest`, every box after it leaves the flow instead.",
  params: z.strictObject({ nodeId: NodeIdSchema, rest: z.boolean().optional() }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    assertEditable(draft, node.id, ctx);
    const flow = flowOf(draft, node.id);
    if (!flow) throw new OpError("NOT_FOUND", "This box is not linked");
    assertFlowsEditable(draft, [node.id], ctx);
    releaseBoxes(draft, p.rest ? flow.boxes.slice(flow.boxes.indexOf(node.id) + 1) : [node.id]);
  },
});

// ── tables and data ───────────────────────────────────────────────────────────

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export const tableSet = defineOp({
  type: "table.set",
  summary: "Set the whole table of a frame: columns, rows, merged cells, header rows and looks.",
  params: z.strictObject({ nodeId: NodeIdSchema, table: TableSchema }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    if (node.type !== "frame") throw new OpError("INVALID_TARGET", "Only a frame holds a table");
    assertEditable(draft, node.id, ctx);
    const next = structuredClone(p.table);
    const old = node.props.table;
    if (old) moveCellWords(draft, node.id, plainCopy(old), next);
    if (!old) node.props.table = next;
    else {
      // Only what differs is written, so that a step of a large table stays small.
      const { rows, ...rest } = next;
      for (const key of Object.keys(old) as (keyof typeof old)[]) {
        if (!Object.hasOwn(next, key)) delete old[key];
      }
      for (const [key, value] of Object.entries(rest)) {
        const at = old as Record<string, unknown>;
        if (!equal(at[key], value)) at[key] = value;
      }
      if (rows.length !== old.rows.length) old.rows = rows;
      else {
        rows.forEach((row, i) => {
          if (!equal(old.rows[i], row)) old.rows[i] = row;
        });
      }
    }
    assertValidNode(draft, node);
  },
});

export const dataSet = defineOp({
  type: "data.set",
  summary: "Set the records that make many designs from one, or remove them with null.",
  params: z.strictObject({ data: DataTableSchema.nullable() }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    if (p.data) draft.data = structuredClone(p.data);
    else delete draft.data;
  },
});

export const EDITORIAL_OPS = [
  pageLayout,
  pageOverride,
  pageLocalise,
  flowLink,
  flowUnlink,
  tableSet,
  dataSet,
] as const;
