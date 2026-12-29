import { current, isDraft } from "immer";
import { z } from "zod";
import { tidyFlows } from "../editorial/flows.ts";
import { loadDocument } from "../migrate.ts";
import type { RuneDocument } from "../schema/document.ts";
import type { RuneNode } from "../schema/nodes.ts";
import { NodeIdSchema, PageIdSchema } from "../schema/primitives.ts";
import { parseTokenPath, visitTokenRefs } from "../tokens.ts";
import { validateDocument } from "../validate.ts";
import {
  asDoc,
  type DocDraft,
  defineOp,
  getNode,
  type OpContext,
  OpError,
  plainCopy,
  subtreeIds,
} from "./core.ts";
import { tidyParents } from "./editorial-ops.ts";
import { bringVariables, dropOverlay } from "./interaction-ops.ts";
import { bringWords } from "./language-ops.ts";

type Entries = Record<string, unknown>;

/** Equal content; the order of keys does not matter, as it changes when a document is checked. */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && same((a as Entries)[k], (b as Entries)[k]))
  );
}

/** Makes `target` equal to `source`, touching only what differs. */
function become(target: Entries, source: Entries): void {
  const before = isDraft(target) ? current(target) : target;
  for (const key of Object.keys(before)) if (!Object.hasOwn(source, key)) delete target[key];
  for (const [key, value] of Object.entries(source)) {
    if (!Object.hasOwn(before, key) || !same(before[key], value)) target[key] = plainCopy(value);
  }
}

function restoreAll(draft: DocDraft, from: RuneDocument): void {
  become(draft.pages, from.pages);
  become(draft.nodes, from.nodes);
  become(draft.assets, from.assets);
  become(draft.dna as Entries, from.dna);
  if (from.components) {
    draft.components ??= {};
    become(draft.components, from.components);
  } else delete draft.components;
  const records = ["componentSets", "modeGroups", "variables", "compositions", "scenes"] as const;
  for (const key of records) {
    const then = from[key];
    if (!then) delete draft[key];
    else {
      draft[key] ??= {};
      become(draft[key] as Entries, then);
    }
  }
  for (const key of ["flows", "data", "languages"] as const) {
    if (!from[key]) delete draft[key];
    else if (!same(draft[key], from[key])) Object.assign(draft, { [key]: plainCopy(from[key]) });
  }
  if (!same(draft.pageOrder, from.pageOrder)) draft.pageOrder = [...from.pageOrder];
  become(draft.settings as Entries, from.settings);
  // The project itself stays the same one: its age is not part of a version.
  const { createdAt, updatedAt } = draft.meta;
  become(draft.meta as Entries, { ...from.meta, createdAt, updatedAt });
}

/** Adds the colours, files and components that something brought back needs and that are gone. */
function bringNeeds(draft: DocDraft, from: RuneDocument, value: unknown): void {
  const queue: unknown[] = [value];
  const bringToken = (group: keyof RuneDocument["dna"], key: string) => {
    const now = draft.dna[group] as Entries;
    const then = from.dna[group] as Entries;
    if (Object.hasOwn(now, key) || !Object.hasOwn(then, key)) return;
    now[key] = plainCopy(then[key]);
    queue.push(then[key]);
    // A text style names its font without a reference.
    if (group === "text") bringToken("font", (then[key] as { font: string }).font);
  };
  while (queue.length > 0) {
    const next = queue.pop();
    visitTokenRefs(next, ({ token }) => {
      const path = parseTokenPath(token);
      if (path) bringToken(path.group, path.key);
    });
    const text = JSON.stringify(next) ?? "";
    for (const asset of Object.values(from.assets)) {
      if (Object.hasOwn(draft.assets, asset.id) || !text.includes(`"${asset.id}"`)) continue;
      draft.assets[asset.id] = plainCopy(asset);
      queue.push(asset);
    }
    for (const component of Object.values(from.components ?? {})) {
      if (!text.includes(`"${component.id}"`)) continue;
      draft.components ??= {};
      if (Object.hasOwn(draft.components, component.id)) continue;
      draft.components[component.id] = { ...component };
      for (const id of subtreeIds(from as DocDraft, component.rootId)) {
        if (Object.hasOwn(draft.nodes, id)) {
          throw new OpError("CONFLICT", `Part of the component "${component.name}" is in use`);
        }
        const node = plainCopy(from.nodes[id]) as RuneNode;
        draft.nodes[id] = node;
        queue.push(node);
      }
    }
  }
}

/** Puts the old tree under `rootId` in place of the present one. The caller links the root. */
function bringTree(draft: DocDraft, from: RuneDocument, rootId: string, ctx: OpContext): void {
  if (Object.hasOwn(draft.nodes, rootId)) {
    for (const id of subtreeIds(draft, rootId)) delete draft.nodes[id];
  }
  const ids = subtreeIds(from as DocDraft, rootId);
  // Something that has moved elsewhere since stays there; the old place gets a copy.
  const renamed = new Map(
    ids.filter((id) => Object.hasOwn(draft.nodes, id)).map((id) => [id, ctx.ids("n")]),
  );
  const nameOf = (id: string) => renamed.get(id) ?? id;
  const nodes = ids.map((id) => {
    const node = plainCopy(from.nodes[id]) as RuneNode;
    node.id = nameOf(id);
    if (node.parentId !== null) node.parentId = nameOf(node.parentId);
    node.children = node.children.map(nameOf);
    if (renamed.has(id)) delete node.anchor;
    draft.nodes[node.id] = node;
    return node;
  });
  bringNeeds(draft, from, nodes);
  bringVariables(draft, from, nodes);
  bringWords(draft, from, new Map(ids.map((id) => [id, nameOf(id)])));
}

function restoreNode(draft: DocDraft, from: RuneDocument, nodeId: string, ctx: OpContext): void {
  const old = Object.hasOwn(from.nodes, nodeId) ? from.nodes[nodeId] : undefined;
  if (!old) throw new OpError("NOT_FOUND", "This version does not have the element yet");
  if (old.parentId === null) {
    throw new OpError("INVALID_TARGET", "Bring back the whole page or component instead");
  }
  const present = Object.hasOwn(draft.nodes, nodeId) ? getNode(draft, nodeId) : undefined;
  const parentId = present ? present.parentId : old.parentId;
  if (parentId === null || !Object.hasOwn(draft.nodes, parentId)) {
    throw new OpError(
      "NOT_FOUND",
      "The place this element was in is gone too. Bring back the whole page instead.",
    );
  }
  bringTree(draft, from, nodeId, ctx);
  getNode(draft, nodeId).parentId = parentId;
  if (!present) {
    const siblings = getNode(draft, parentId).children;
    const before = from.nodes[parentId]?.children.indexOf(nodeId) ?? siblings.length;
    siblings.splice(Math.min(before, siblings.length), 0, nodeId);
  }
}

function restorePage(draft: DocDraft, from: RuneDocument, pageId: string, ctx: OpContext): void {
  const old = Object.hasOwn(from.pages, pageId) ? from.pages[pageId] : undefined;
  if (!old) throw new OpError("NOT_FOUND", "This version does not have the page yet");
  const present = Object.hasOwn(draft.pages, pageId) ? draft.pages[pageId] : undefined;
  if (present && present.rootId !== old.rootId) {
    for (const id of subtreeIds(draft, present.rootId)) delete draft.nodes[id];
  }
  if (present?.rootId !== old.rootId && Object.hasOwn(draft.nodes, old.rootId)) {
    throw new OpError("CONFLICT", "The page's content is in use by another page");
  }
  const page = plainCopy(old);
  const taken = new Set(
    Object.values(draft.pages).flatMap((p) => (p.id === pageId ? [] : [p.slug])),
  );
  if (taken.has(page.slug)) {
    // Another page took its address since; the one that comes back gets a free one.
    const base = page.slug || "page";
    let n = 2;
    while (taken.has(`${base}-${n}`)) n++;
    page.slug = `${base}-${n}`;
  }
  draft.pages[pageId] = page;
  if (!page.overlay) dropOverlay(draft, pageId);
  bringTree(draft, from, old.rootId, ctx);
  bringNeeds(draft, from, page);
  if (!draft.pageOrder.includes(pageId)) {
    const at = Math.min(from.pageOrder.indexOf(pageId), draft.pageOrder.length);
    draft.pageOrder.splice(at, 0, pageId);
  }
}

export const versionRestore = defineOp({
  type: "version.restore",
  summary: "Bring back an earlier version: everything, one page, or one element with its contents.",
  params: z
    .strictObject({
      /** The earlier document. Checked, and brought up to date, like any stored project. */
      document: z.record(z.string(), z.unknown()),
      pageId: PageIdSchema.optional(),
      nodeId: NodeIdSchema.optional(),
    })
    .refine((p) => !(p.pageId && p.nodeId), { message: "Choose a page or an element, not both" }),
  actors: ["user", "system"],
  apply(draft, p, ctx) {
    const loaded = loadDocument(p.document);
    if (!loaded.ok) {
      const why = loaded.reason === "too-new" ? "" : "This version is damaged: ";
      throw new OpError("INVALID_PARAMS", `${why}${loaded.message}`);
    }
    if (p.nodeId) restoreNode(draft, loaded.doc, p.nodeId, ctx);
    else if (p.pageId) restorePage(draft, loaded.doc, p.pageId, ctx);
    else return restoreAll(draft, loaded.doc);
    tidyFlows(draft);
    tidyParents(draft);
    const checked = validateDocument(plainCopy(asDoc(draft)));
    const issue = checked.ok ? undefined : checked.issues[0];
    if (issue) throw new OpError("INVALID_RESULT", issue.message, issue.path);
  },
});

export const VERSION_OPS = [versionRestore];
