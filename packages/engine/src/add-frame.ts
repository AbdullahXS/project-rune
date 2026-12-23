/**
 * Adding a composition to an open project as a new frame. Kept apart from composing itself, so
 * the screen that only adds does not load the composer.
 */
import {
  commit,
  createId,
  type IdFactory,
  isMediaAsset,
  type NodeSpec,
  type Operation,
  type RuneDocument,
  type VectorAsset,
} from "@rune/document";
import { contentOf } from "./content.ts";
import type { GenerateRequest, Target } from "./generate.ts";

export interface NewFrame {
  /** One undo step. */
  operations: Operation[];
  /** The document after them. */
  preview: RuneDocument;
  pageId: string;
}

const GAP = 160;

export const slugs = (doc: RuneDocument, name: string) => {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "frame";
  const taken = new Set(Object.values(doc.pages).map((p) => p.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
};

/** Where the next frame goes: to the right of everything, level with `beside`. */
export function place(doc: RuneDocument, beside?: string) {
  const pages = Object.values(doc.pages);
  const x = Math.max(0, ...pages.map((p) => (p.position?.x ?? 0) + (p.artboard?.width ?? 0)));
  return { x: x + GAP, y: (beside ? doc.pages[beside]?.position?.y : undefined) ?? 0 };
}

/** Points colour tokens of one document at the other's token with the same role. */
function colourMap(from: RuneDocument, to: RuneDocument) {
  const byRole = new Map(Object.entries(to.dna.color).map(([key, c]) => [c.role, key]));
  const map = new Map<string, unknown>();
  for (const [key, c] of Object.entries(from.dna.color)) {
    const same = to.dna.color[key]?.role === c.role ? key : byRole.get(c.role);
    map.set(`color.${key}`, same ? { token: `color.${same}` } : c.value);
  }
  return map;
}

function remap<T>(value: T, colours: Map<string, unknown>, assets: Map<string, string>): T {
  if (Array.isArray(value)) return value.map((v) => remap(v, colours, assets)) as T;
  if (typeof value === "string") return (assets.get(value) ?? value) as T;
  if (!value || typeof value !== "object") return value;
  const token = (value as { token?: unknown }).token;
  if (typeof token === "string" && colours.has(token)) return colours.get(token) as T;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, remap(v, colours, assets)]),
  ) as T;
}

/** A node and everything under it as something that can be inserted, with new ids. */
export function specOf(doc: RuneDocument, id: string, ids: IdFactory): NodeSpec {
  const { id: _, parentId: _parent, children, anchor: _anchor, ...node } = doc.nodes[id]!;
  return {
    ...structuredClone(node),
    id: ids("n"),
    children: children.map((child) => specOf(doc, child, ids)),
  } as NodeSpec;
}

export const apply = (doc: RuneDocument, ops: Operation[]) => {
  const result = commit(doc, ops, { actor: "user", ids: createId, maxOps: 20_000 });
  if (!result.ok) throw new Error(`${result.error.opType}: ${result.error.message}`);
  return result.doc;
};

function sameDrawing(doc: RuneDocument, asset: VectorAsset) {
  const shape = ({ id: _, ...rest }: VectorAsset) => JSON.stringify(rest);
  const wanted = shape(asset);
  return Object.values(doc.assets).find((a) => a.kind === "vector" && shape(a) === wanted)?.id;
}

/** Adds the first page of `source` to `doc` as a new frame, in `doc`'s colour tokens. */
export function addFrame(
  doc: RuneDocument,
  source: RuneDocument,
  name: string,
  ids: IdFactory = createId,
): NewFrame {
  const from = source.pages[source.pageOrder[0]!]!;
  const colours = colourMap(source, doc);
  const assets = new Map<string, string>();
  const operations: Operation[] = [];
  for (const asset of Object.values(source.assets)) {
    // A generated page never shows footage or sound.
    if (isMediaAsset(asset)) continue;
    // A picture or drawing the project already has is used as it is.
    if (asset.kind !== "vector" && doc.assets[asset.id]) continue;
    const mine = remap(asset, colours, new Map());
    const have = mine.kind === "vector" ? sameDrawing(doc, mine) : undefined;
    const id = have ?? ids("a");
    assets.set(asset.id, id);
    if (!have) operations.push({ type: "asset.add", params: { asset: { ...mine, id } } });
  }
  const pageId = ids("p");
  const rootId = ids("n");
  operations.push({
    type: "page.add",
    params: {
      pageId,
      rootId,
      name,
      slug: slugs(doc, name),
      ...(from.artboard && { artboard: from.artboard, position: place(doc) }),
    },
  });
  for (const child of source.nodes[from.rootId]!.children) {
    const node = remap(specOf(source, child, ids), colours, assets);
    operations.push({ type: "node.insert", params: { parentId: rootId, node } });
  }
  return { operations, preview: apply(doc, operations), pageId };
}

/** The request that gives other arrangements of what a frame already says. */
export function versionsOf(doc: RuneDocument, pageId: string, seed = 0): GenerateRequest {
  const page = doc.pages[pageId]!;
  const target: Target = !page.artboard ? "website" : doc.meta.kind === "ui" ? "ui" : "graphic";
  return {
    target,
    width: page.artboard?.width ?? 1280,
    height: page.artboard?.height ?? 800,
    purpose: `${doc.meta.name} ${page.name}`,
    content: contentOf(doc, pageId),
    assets: doc.assets,
    dna: doc.dna,
    seed,
  };
}
