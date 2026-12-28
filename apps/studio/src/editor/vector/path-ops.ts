/** Continuing, joining, splitting and closing paths. All pure; anchors are in artwork coordinates. */
import { createId, type VectorAsset, type VectorNode } from "@rune/document";
import {
  type Anchor,
  curveLength,
  cutProfile,
  fromAnchors,
  invert,
  isIdentity,
  type Matrix,
  matrixOf,
  multiply,
  type Point,
  parsePath,
  profileOf,
  type SubPath,
  serializePath,
  toAnchors,
  toCubicSubpaths,
  transformSegments,
  turnProfile,
} from "@rune/graphics";
import { withProfile } from "./line-widths.ts";
import { asPath, childrenOf, leavesOf, type PathNode, parentMatrix, removeNodes } from "./model.ts";

export type End = "start" | "end";
export interface PathEnd {
  id: string;
  subpath: number;
  end: End;
}

const matrixFor = (asset: VectorAsset, id: string): Matrix =>
  multiply(parentMatrix(asset, id), matrixOf(asset.nodes[id]?.transform));

/** Untouched segments keep their arcs, which a transform would turn into cubics. */
const mapped = (segments: ReturnType<typeof parsePath>, m: Matrix) =>
  isIdentity(m) ? segments : transformSegments(segments, m);

/** The subpaths of a path node, as anchors in artwork coordinates. */
export function artSubpaths(asset: VectorAsset, id: string): SubPath[] {
  const node = asset.nodes[id];
  if (!node || node.type === "group") return [];
  return toAnchors(mapped(parsePath(asPath(node).d), matrixFor(asset, id)));
}

/** The same curve walked the other way: handles swap and arcs turn the other way round. */
export function reverseAnchors(anchors: readonly Anchor[]): Anchor[] {
  const out = [...anchors].reverse();
  return out.map((anchor, i) => {
    // The arc that arrives here is the one that used to arrive at the previous anchor in this list.
    const arc = out[i - 1]?.arc;
    const { in: before, out: after, arc: _, ...rest } = anchor;
    return {
      ...rest,
      ...(after && { in: after }),
      ...(before && { out: before }),
      ...(arc && { arc: { ...arc, sweep: !arc.sweep } }),
    };
  });
}

/** Writes artwork-space subpaths back into a path node, in the node's own coordinates. */
function write(asset: VectorAsset, id: string, subpaths: readonly SubPath[]): VectorAsset {
  const node = asset.nodes[id];
  const inverse = invert(matrixFor(asset, id));
  if (!node || node.type === "group" || !inverse) return asset;
  const d = serializePath(mapped(fromAnchors(subpaths), inverse));
  return { ...asset, nodes: { ...asset.nodes, [id]: { ...asPath(node), d } } };
}

const pathLength = (path: SubPath | null) =>
  path
    ? toCubicSubpaths(fromAnchors([path])).reduce(
        (sum, s) => sum + s.curves.reduce((a, c) => a + curveLength(c), 0),
        0,
      )
    : 0;

/** The end of an open path within `reach` of the point, topmost first. */
export function endAt(
  asset: VectorAsset,
  scope: string | null,
  at: Point,
  reach: number,
  skip?: PathEnd,
): PathEnd | null {
  const ids = childrenOf(asset, scope).flatMap((id) => leavesOf(asset, id).map((n) => n.id));
  for (const id of ids.reverse()) {
    if (asset.nodes[id]?.hidden) continue;
    const subpaths = artSubpaths(asset, id);
    for (let subpath = 0; subpath < subpaths.length; subpath++) {
      const path = subpaths[subpath]!;
      if (path.closed) continue;
      for (const end of ["end", "start"] as const) {
        if (skip && skip.id === id && skip.subpath === subpath && skip.end === end) continue;
        const anchor = end === "end" ? path.anchors.at(-1) : path.anchors[0];
        if (anchor && Math.hypot(anchor.x - at.x, anchor.y - at.y) <= reach) {
          return { id, subpath, end };
        }
      }
    }
  }
  return null;
}

/** The anchors of one subpath, ordered so that drawing carries on from the picked end. */
export function anchorsFrom(asset: VectorAsset, from: PathEnd): Anchor[] {
  const anchors = artSubpaths(asset, from.id)[from.subpath]?.anchors ?? [];
  return from.end === "end" ? anchors : reverseAnchors(anchors);
}

const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-3;

/** `second` appended to `first`; ends that touch become one point. */
function chain(first: readonly Anchor[], second: readonly Anchor[]): Anchor[] {
  const a = first.at(-1);
  const b = second[0];
  if (!a || !b || !near(a, b)) return [...first, ...second];
  return [
    ...first.slice(0, -1),
    { ...a, ...(b.out && { out: b.out }), smooth: false },
    ...second.slice(1),
  ];
}

/**
 * Saves what was drawn from `from`. `to` is the end of another open path that was clicked last:
 * the two become one.
 */
export function extendPath(
  asset: VectorAsset,
  from: PathEnd,
  anchors: readonly Anchor[],
  closed: boolean,
  to?: PathEnd | null,
): VectorAsset {
  const subpaths = artSubpaths(asset, from.id);
  if (!subpaths[from.subpath]) return asset;
  let line = [...anchors];
  let removeSubpath = -1;
  let removeNode: string | null = null;
  if (to) {
    const other = artSubpaths(asset, to.id);
    const target = other[to.subpath]?.anchors ?? [];
    line = chain(line, to.end === "start" ? target : reverseAnchors(target));
    if (to.id === from.id) removeSubpath = to.subpath;
    else if (other.length === 1) removeNode = to.id;
  }
  const next = subpaths.flatMap((path, i) =>
    i === from.subpath ? [{ anchors: line, closed }] : i === removeSubpath ? [] : [path],
  );
  let out = write(asset, from.id, next);
  if (to && to.id !== from.id) {
    if (removeNode) out = removeNodes(out, [removeNode]);
    else {
      out = write(
        out,
        to.id,
        artSubpaths(out, to.id).filter((_, i) => i !== to.subpath),
      );
    }
  }
  return out;
}

/** Joins the two closest open ends among the selected paths, or closes a single open path. */
export function joinPaths(asset: VectorAsset, ids: readonly string[]): VectorAsset | null {
  const open = ids.flatMap((id) =>
    artSubpaths(asset, id).flatMap((path, subpath) =>
      path.closed ? [] : [{ id, subpath, anchors: path.anchors }],
    ),
  );
  const first = open[0];
  if (!first) return null;
  const second = open[1];
  if (!second) {
    if (first.anchors.length < 3) return null;
    return write(
      asset,
      first.id,
      artSubpaths(asset, first.id).map((p, i) =>
        i === first.subpath ? { ...p, closed: true } : p,
      ),
    );
  }
  const point = (path: (typeof open)[number], end: End) =>
    (end === "start" ? path.anchors[0] : path.anchors.at(-1)) as Anchor;
  let best: { a: End; b: End; distance: number } | null = null;
  for (const a of ["start", "end"] as const) {
    for (const b of ["start", "end"] as const) {
      const p = point(first, a);
      const q = point(second, b);
      const distance = Math.hypot(p.x - q.x, p.y - q.y);
      if (!best || distance < best.distance) best = { a, b, distance };
    }
  }
  const from: PathEnd = { id: first.id, subpath: first.subpath, end: best!.a };
  return extendPath(asset, from, anchorsFrom(asset, from), false, {
    id: second.id,
    subpath: second.subpath,
    end: best!.b,
  });
}

/**
 * Cuts a path at an anchor. A closed path opens there; an open one becomes two shapes with the
 * same look. Returns the ids to select, or null at the very end of an open path.
 */
export function splitPath(
  asset: VectorAsset,
  id: string,
  at: { subpath: number; anchor: number },
): { asset: VectorAsset; ids: string[] } | null {
  const node = asset.nodes[id] as PathNode | undefined;
  const subpaths = artSubpaths(asset, id);
  const path = subpaths[at.subpath];
  if (!node || !path?.anchors[at.anchor]) return null;
  const { anchors } = path;
  if (path.closed) {
    const turned = [...anchors.slice(at.anchor), ...anchors.slice(0, at.anchor)];
    const start = turned[0]!;
    const { in: before, arc, ...head } = start;
    const tail: Anchor = {
      x: start.x,
      y: start.y,
      smooth: false,
      ...(before && { in: before }),
      ...(arc && { arc }),
    };
    const opened = { anchors: [head, ...turned.slice(1), tail], closed: false };
    let next = write(
      asset,
      id,
      subpaths.map((p, i) => (i === at.subpath ? opened : p)),
    );
    if (node.strokeProfile) {
      const before = pathLength({ anchors: anchors.slice(0, at.anchor + 1), closed: false });
      const share = before / (pathLength(path) || 1);
      next = withProfile(next, id, turnProfile(node.strokeProfile, share));
    }
    return { asset: next, ids: [id] };
  }
  if (at.anchor === 0 || at.anchor === anchors.length - 1) return null;
  const head = subpaths.map((p, i) =>
    i === at.subpath ? { anchors: anchors.slice(0, at.anchor + 1), closed: false } : p,
  );
  const second: VectorNode = { ...node, id: createId("v") };
  const siblings = (list: readonly string[]) =>
    list.flatMap((c) => (c === id ? [c, second.id] : [c]));
  let next: VectorAsset = {
    ...asset,
    nodes: Object.fromEntries(
      Object.entries(asset.nodes).map(([key, n]) => [
        key,
        n.type === "group" ? { ...n, children: siblings(n.children) } : n,
      ]),
    ),
    rootIds: siblings(asset.rootIds),
  };
  next.nodes[second.id] = second;
  next = write(next, id, head);
  next = write(next, second.id, [{ anchors: anchors.slice(at.anchor), closed: false }]);
  if (node.strokeProfile || node.strokeTaper) {
    // Each piece keeps the widths it had as part of the whole.
    const length = (which: string) => pathLength(artSubpaths(next, which)[at.subpath] ?? null);
    const [a, b] = [length(id), pathLength(artSubpaths(next, second.id)[0] ?? null)];
    const cut = a / (a + b || 1);
    next = withProfile(next, id, cutProfile(profileOf(node), 0, cut));
    next = withProfile(next, second.id, cutProfile(profileOf(node), cut, 1));
  }
  return { asset: next, ids: [id, second.id] };
}
