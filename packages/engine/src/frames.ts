/**
 * Bringing a composition into an open project, making other versions of a frame and adapting a
 * frame to another size. All of it adds a new frame; the original is never touched.
 */
import {
  commit,
  createId,
  type IdFactory,
  type NodeSpec,
  type Operation,
  type RuneDocument,
  type StyleProps,
} from "@rune/document";
import { contentOf } from "./content.ts";
import { type GenerateRequest, generateSteps, type Target } from "./generate.ts";
import { collisions, readableText } from "./styles.ts";

export interface NewFrame {
  /** One undo step. */
  operations: Operation[];
  /** The document after them. */
  preview: RuneDocument;
  pageId: string;
}

const GAP = 160;

const slugs = (doc: RuneDocument, name: string) => {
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
function place(doc: RuneDocument, beside?: string) {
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

const apply = (doc: RuneDocument, ops: Operation[]) => {
  const result = commit(doc, ops, { actor: "user", ids: createId, maxOps: 20_000 });
  if (!result.ok) throw new Error(`${result.error.opType}: ${result.error.message}`);
  return result.doc;
};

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
    // A picture the project already has is used as it is.
    if (asset.kind !== "vector" && doc.assets[asset.id]) continue;
    const id = ids("a");
    assets.set(asset.id, id);
    operations.push({
      type: "asset.add",
      params: { asset: { ...remap(asset, colours, new Map()), id } },
    });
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

/** A copy of a frame resized: positions follow the canvas, sizes follow the smaller change. */
function scaled(doc: RuneDocument, pageId: string, width: number, height: number): NewFrame {
  const page = doc.pages[pageId]!;
  const { width: W, height: H } = page.artboard!;
  const sx = width / W;
  const sy = height / H;
  const s = Math.min(sx, sy);
  const r = Math.round;

  const resize = (node: NodeSpec, depth: number): NodeSpec => {
    const base: Record<string, unknown> = { ...node.style?.base };
    const num = (key: string) =>
      typeof base[key] === "number" ? (base[key] as number) : undefined;
    const w = num("width");
    const h = num("height");
    const art = node.type === "vector" || node.type === "image" || node.type === "icon";
    // Something that covers the canvas goes on covering it; drawings otherwise keep their shape.
    const fullX = w !== undefined && w >= W * 0.95;
    const fullY = h !== undefined && h >= H * 0.95;
    const nextW = w === undefined ? undefined : r(w * (fullX || !art ? sx : s));
    const nextH = h === undefined ? undefined : r(h * (fullY || !art ? sy : s));
    if (depth === 0) {
      base.width = width;
      base.height = height;
    } else {
      if (base.position === "absolute") {
        const left = num("left");
        const top = num("top");
        if (left !== undefined)
          base.left = fullX || w === undefined ? r(left * sx) : r((left + w / 2) * sx - nextW! / 2);
        if (top !== undefined)
          base.top = fullY || h === undefined ? r(top * sy) : r((top + h / 2) * sy - nextH! / 2);
      }
      if (nextW !== undefined) base.width = nextW;
      if (nextH !== undefined) base.height = nextH;
    }
    for (const key of Object.keys(base)) {
      const v = num(key);
      if (v === undefined) continue;
      if (
        /^(gap|rowGap|columnGap|padding|margin|borderRadius|border.*Width|minHeight|maxWidth)/.test(
          key,
        )
      )
        base[key] = key === "borderRadius" && v >= 999 ? v : r(v * s);
      if (key === "fontSize") base[key] = Math.min(400, Math.max(6, r(v * s * 10) / 10));
    }
    return {
      ...node,
      style: { ...node.style, base: base as StyleProps },
      ...(node.children && { children: node.children.map((c) => resize(c, depth + 1)) }),
    };
  };

  const id = createId("p");
  const rootId = createId("n");
  const name = `${page.name} ${width}×${height}`.slice(0, 120);
  const operations: Operation[] = [
    {
      type: "page.add",
      params: {
        pageId: id,
        rootId,
        name,
        slug: slugs(doc, name),
        artboard: { width, height },
        position: place(doc, pageId),
      },
    },
    ...doc.nodes[page.rootId]!.children.map(
      (child): Operation => ({
        type: "node.insert",
        params: { parentId: rootId, node: resize(specOf(doc, child, createId), 0) },
      }),
    ),
  ];
  return { operations, preview: apply(doc, operations), pageId: id };
}

export interface Adapted extends NewFrame {
  /** "resized" keeps the arrangement; "rearranged" composed the same content anew. */
  method: "resized" | "rearranged";
  omitted: string[];
}

/**
 * The frame at another size, as a new frame. The arrangement is kept when it still works there,
 * and composed again from the same words and pictures when it does not.
 */
export function* adaptSteps(
  doc: RuneDocument,
  pageId: string,
  size: { width: number; height: number },
): Generator<number, Adapted> {
  const page = doc.pages[pageId];
  if (!page?.artboard) throw new Error("A responsive page has no fixed size to change");
  const before = collisions(doc, [pageId]);
  const shape = size.width / size.height / (page.artboard.width / page.artboard.height);
  if (shape > 0.7 && shape < 1.45) {
    const made = scaled(doc, pageId, size.width, size.height);
    yield 0;
    const fixes = readableText(made.preview, [made.pageId]);
    const preview = apply(made.preview, fixes);
    if (collisions(preview, [made.pageId]) <= before) {
      const operations = [...made.operations, ...fixes];
      return { operations, preview, pageId: made.pageId, method: "resized", omitted: [] };
    }
    yield 0;
  }
  const request = { ...versionsOf(doc, pageId), ...size, count: 4 };
  const found = yield* generateSteps(request);
  const best = found[0]!;
  const name = `${page.name} ${size.width}×${size.height}`.slice(0, 120);
  const made = addFrame(doc, best.doc, name);
  return { ...made, method: "rearranged", omitted: best.omitted };
}

export function adapt(doc: RuneDocument, pageId: string, size: { width: number; height: number }) {
  const steps = adaptSteps(doc, pageId, size);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}
