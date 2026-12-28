/** Between a flat box and the page: the lines on top, a frame for the artwork of each face below. */
import { artBoxes, type Dieline, dielineAsset, type LayerId, PX } from "@rune/dielines";
import {
  createId,
  type NodeSpec,
  type Operation,
  type RuneDocument,
  type RuneNode,
  type VectorAsset,
} from "@rune/document";
import { freeName, freeSlug } from "../../editor/pages/page-commands.ts";
import { artboardSection, backgroundToken, validSize } from "../../features/projects/artboards.ts";
import { nodesShowing } from "../open.ts";

const px = (mm: number) => Math.round(mm * PX * 1000) / 1000;
export const pageSize = (d: Dieline) => ({
  width: Math.ceil(d.frame.width * PX),
  height: Math.ceil(d.frame.height * PX),
});

/** Place of each face's artwork inside the box, in page pixels. */
const places = (d: Dieline) =>
  artBoxes(d).map((b) => ({
    name: b.panel.name,
    left: px(b.x - d.frame.x),
    top: px(b.y - d.frame.y),
    width: px(b.width),
    height: px(b.height),
  }));

const artFrame = ({ name, ...box }: ReturnType<typeof places>[number]): NodeSpec => ({
  type: "frame",
  name,
  style: { base: { position: "absolute", overflow: "hidden", ...box } },
});

/** The box as one element. The lines are locked on top, so clicks reach the artwork. */
export function boxSpec(d: Dieline, asset: VectorAsset, at: { x: number; y: number }): NodeSpec {
  const [width, height] = [px(d.frame.width), px(d.frame.height)];
  return {
    id: createId("n"),
    type: "frame",
    name: d.kind.label,
    style: { base: { position: "absolute", left: at.x, top: at.y, width, height } },
    children: [
      ...places(d).map(artFrame),
      {
        id: createId("n"),
        type: "vector",
        name: "Dieline",
        props: { assetId: asset.id },
        a11y: { decorative: true },
        style: { base: { position: "absolute", left: 0, top: 0, width, height } },
      },
    ],
  };
}

const locked = (box: NodeSpec): Operation => ({
  type: "node.setLocked",
  params: { nodeId: box.children?.at(-1)?.id as string, locked: true },
});

/** A page as large as the flat box with its bleed, so that it prints at true size. */
export function newPageOps(
  doc: RuneDocument,
  d: Dieline,
  hidden: ReadonlySet<LayerId>,
): { ops: Operation[]; pageId: string } | null {
  const size = pageSize(d);
  if (!validSize(size.width) || !validSize(size.height)) return null;
  const [pageId, rootId] = [createId("p"), createId("n")];
  const name = freeName(doc, d.kind.label);
  const section = artboardSection(rootId, size, backgroundToken(doc));
  const asset = dielineAsset(d, hidden);
  const box = boxSpec(d, asset, { x: 0, y: 0 });
  const { node } = section.params as { node: NodeSpec };
  node.children = [box];
  return {
    pageId,
    ops: [
      { type: "asset.add", params: { asset } },
      {
        type: "page.add",
        params: { pageId, rootId, name, slug: freeSlug(doc, name), artboard: size },
      },
      section,
      locked(box),
    ],
  };
}

export function placeOps(
  d: Dieline,
  hidden: ReadonlySet<LayerId>,
  parentId: string,
  at: { x: number; y: number },
): { ops: Operation[]; nodeId: string } {
  const asset = dielineAsset(d, hidden);
  const box = boxSpec(d, asset, at);
  return {
    nodeId: box.id as string,
    ops: [
      { type: "asset.add", params: { asset } },
      { type: "node.insert", params: { parentId, node: box } },
      locked(box),
    ],
  };
}

export interface Placed {
  asset: VectorAsset;
  lines: RuneNode;
  box: RuneNode;
  pageId: string | null;
}

/** The box a dieline on the page belongs to. */
export function placedBox(
  doc: RuneDocument,
  assetId: string,
  nodeId: string | null,
): Placed | null {
  const asset = doc.assets[assetId];
  if (asset?.kind !== "vector") return null;
  const lines = (nodeId ? doc.nodes[nodeId] : undefined) ?? nodesShowing(doc, assetId)[0];
  const box = lines?.parentId ? doc.nodes[lines.parentId] : undefined;
  if (!lines || box?.type !== "frame") return null;
  let top: RuneNode = box;
  while (top.parentId && doc.nodes[top.parentId]) top = doc.nodes[top.parentId] as RuneNode;
  const pageId = doc.pageOrder.find((id) => doc.pages[id]?.rootId === top.id) ?? null;
  return { asset, lines, box, pageId };
}

/**
 * New sizes for every place the box is used. Frames are found by the name of their face and keep
 * their artwork; faces of another kind of box get new frames, and empty old ones go.
 */
export function updateOps(
  doc: RuneDocument,
  old: VectorAsset,
  was: Dieline,
  d: Dieline,
  hidden: ReadonlySet<LayerId>,
): Operation[] {
  const next = { ...dielineAsset(d, hidden), id: old.id };
  if (old.name !== was.kind.label) next.name = old.name;
  const ops: Operation[] = [{ type: "asset.replace", params: { asset: next } }];
  const style = (nodeId: string, set: Record<string, unknown>) =>
    ops.push({ type: "node.updateStyle", params: { nodeId, target: "base", set } });
  const [width, height] = [px(d.frame.width), px(d.frame.height)];
  const names = new Set(places(was).map((p) => p.name));
  const seen = new Set<string>();
  for (const lines of nodesShowing(doc, old.id)) {
    style(lines.id, { width, height });
    const box = lines.parentId ? doc.nodes[lines.parentId] : undefined;
    if (box?.type !== "frame" || seen.has(box.id)) continue;
    seen.add(box.id);
    style(box.id, { width, height });
    const frames = box.children.flatMap((id) => {
      const n = doc.nodes[id];
      return n?.type === "frame" ? [n] : [];
    });
    const kept = new Set<string>();
    places(d).forEach((place, index) => {
      const { name, ...size } = place;
      const frame = frames.find((f) => f.name === name && !kept.has(f.id));
      if (frame) {
        kept.add(frame.id);
        style(frame.id, size);
      } else {
        ops.push({
          type: "node.insert",
          params: { parentId: box.id, index, node: artFrame(place) },
        });
      }
    });
    for (const f of frames) {
      if (!kept.has(f.id) && names.has(f.name ?? "") && f.children.length === 0) {
        ops.push({ type: "node.delete", params: { nodeId: f.id } });
      }
    }
    // A page made for the box grows and shrinks with it.
    const section = box.parentId ? doc.nodes[box.parentId] : undefined;
    const page = Object.values(doc.pages).find((p) => p.rootId === section?.parentId);
    const [before, after] = [pageSize(was), pageSize(d)];
    if (
      section &&
      page?.artboard?.width === before.width &&
      page.artboard.height === before.height &&
      validSize(after.width) &&
      validSize(after.height)
    ) {
      ops.push({ type: "page.update", params: { pageId: page.id, artboard: after } });
      style(section.id, after);
    }
  }
  return ops;
}
