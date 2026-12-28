import { z } from "zod";
import { ArtboardSchema, PagePositionSchema, SlugSchema } from "../schema/document.ts";
import type { RuneNode } from "../schema/nodes.ts";
import { NodeIdSchema, PageIdSchema } from "../schema/primitives.ts";
import { ALL_ACTORS, type DocDraft, defineOp, OpError } from "./core.ts";

const getPage = (draft: DocDraft, id: string) => {
  const page = Object.hasOwn(draft.pages, id) ? draft.pages[id] : undefined;
  if (!page) throw new OpError("NOT_FOUND", `Page ${id} does not exist`);
  return page;
};

const getSize = (draft: DocDraft, id: string) => {
  const { size } = getPage(draft, id);
  if (!size) throw new OpError("INVALID_TARGET", "This page does not follow another");
  return size;
};

export const sizesAdd = defineOp({
  type: "sizes.add",
  summary: "Add another size of a fixed-size page. It follows that page, which is the master.",
  params: z.strictObject({
    pageId: PageIdSchema,
    newPageId: PageIdSchema.optional(),
    name: z.string().min(1).max(120),
    slug: SlugSchema,
    artboard: ArtboardSchema,
    position: PagePositionSchema.optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    let master = getPage(draft, p.pageId);
    // A size of a size is one more size of the same master.
    if (master.size) master = getPage(draft, master.size.of);
    if (!master.artboard) {
      throw new OpError("INVALID_TARGET", "Only a page with a fixed size can have other sizes");
    }
    const pageId = p.newPageId ?? ctx.ids("p");
    const rootId = ctx.ids("n");
    if (Object.hasOwn(draft.pages, pageId)) throw new OpError("CONFLICT", `Page ${pageId} exists`);
    if (draft.pageOrder.length >= 200) throw new OpError("LIMIT", "A project can have 200 pages");
    if (Object.values(draft.pages).some((page) => page.slug === p.slug)) {
      throw new OpError("CONFLICT", `Slug "${p.slug}" is already used`);
    }
    const root: RuneNode = {
      id: rootId,
      type: "root",
      parentId: null,
      children: [],
      props: {},
      style: { base: {} },
    };
    draft.nodes[rootId] = root;
    draft.pages[pageId] = {
      id: pageId,
      name: p.name,
      slug: p.slug,
      rootId,
      artboard: { ...p.artboard },
      size: { of: master.id, links: { [master.rootId]: rootId } },
      ...(p.position && { position: { ...p.position } }),
    };
    draft.pageOrder.push(pageId);
    // Its content arrives with every other change to the master, at the end of the transaction.
  },
});

export const sizesReset = defineOp({
  type: "sizes.reset",
  summary:
    "Make a size follow its master again: everything, one element, one value of an element, or one element that was left out (removed: the master's node id).",
  params: z.strictObject({
    pageId: PageIdSchema,
    nodeId: NodeIdSchema.optional(),
    key: z.string().max(100).optional(),
    removed: NodeIdSchema.optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const size = getSize(draft, p.pageId);
    if (ctx.actor !== "user" && !p.removed) {
      const own = p.nodeId ? [size.own?.[p.nodeId] ?? []] : Object.values(size.own ?? {});
      if (own.some((keys) => keys.includes("rules")) && (!p.key || p.key === "rules")) {
        throw new OpError("INVALID_TARGET", "Only a person can change the rules of an element");
      }
    }
    if (p.removed) {
      size.removed = (size.removed ?? []).filter((id) => id !== p.removed);
    } else if (p.nodeId) {
      const keys = p.key ? (size.own?.[p.nodeId] ?? []).filter((k) => k !== p.key) : [];
      if (keys.length > 0 && size.own) size.own[p.nodeId] = keys;
      else if (size.own) delete size.own[p.nodeId];
    } else {
      delete size.own;
      delete size.removed;
    }
    if (size.removed?.length === 0) delete size.removed;
    if (size.own && Object.keys(size.own).length === 0) delete size.own;
  },
});

export const sizesDetach = defineOp({
  type: "sizes.detach",
  summary: "Stop a size from following its master. Its content stays as it is.",
  params: z.strictObject({ pageId: PageIdSchema }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    getSize(draft, p.pageId);
    delete getPage(draft, p.pageId).size;
  },
});

export const SIZE_OPS = [sizesAdd, sizesReset, sizesDetach] as const;
