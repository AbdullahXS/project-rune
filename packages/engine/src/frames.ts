/**
 * Bringing a composition into an open project, making other versions of a frame and adapting a
 * frame to another size. All of it adds a new frame; the original is never touched.
 */
import {
  createId,
  type NodeSpec,
  type Operation,
  type RuneDocument,
  type StyleProps,
} from "@rune/document";
import { addFrame, apply, type NewFrame, place, slugs, specOf, versionsOf } from "./add-frame.ts";
import { generateSteps } from "./generate.ts";
import { collisions, readableText } from "./styles.ts";

export { addFrame, type NewFrame, specOf, versionsOf } from "./add-frame.ts";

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
      if (key === "fontSize") {
        // What the element's rules allow limits the new size.
        const range = node.rules?.size;
        base[key] = Math.min(range?.max ?? 400, Math.max(range?.min ?? 6, r(v * s * 10) / 10));
      }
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
  // Keeping everything comes before looking best.
  const best = found.find((c) => !c.omitted.length) ?? found[0]!;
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
