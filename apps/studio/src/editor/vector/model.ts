/** Editing operations on a vector asset. All pure: each returns a new asset. */
import { createId, type VectorAsset, type VectorNode } from "@rune/document";
import {
  type Anchor,
  alignRects,
  applyMatrix,
  bakeNode,
  bounds,
  copyMatrices,
  copyOpacity,
  decompose,
  distributeRects,
  fromAnchors,
  IDENTITY,
  insertPoint,
  invert,
  liveOf,
  type Matrix,
  matrixOf,
  multiply,
  type Point,
  parsePath,
  type Rect,
  type SubPath,
  scaling,
  serializePath,
  toAnchors,
  toPathNode,
  transformSegments,
  translation,
  unionRects,
} from "@rune/graphics";

export type Leaf = Exclude<VectorNode, { type: "group" }>;
export type PathNode = Extract<VectorNode, { type: "path" }>;
export type Paint = NonNullable<VectorNode["fill"]>;
export type AlignMode = "left" | "center" | "right" | "top" | "middle" | "bottom";
export type ZOrder = "front" | "forward" | "backward" | "back";

export interface Result {
  asset: VectorAsset;
  ids: string[];
}

/** Whether the outline has ends that can carry an arrow. */
export function isOpen(node: VectorNode): boolean {
  return node.type === "line" || (node.type === "path" && !node.live && !/z\s*$/i.test(node.d));
}

/** The group that lists this node, or `null` for a root. */
export function parentOf(asset: VectorAsset, id: string): string | null {
  for (const node of Object.values(asset.nodes)) {
    if (node.type === "group" && node.children.includes(id)) return node.id;
  }
  return null;
}

export function childrenOf(asset: VectorAsset, parent: string | null): string[] {
  if (parent === null) return asset.rootIds;
  const node = asset.nodes[parent];
  return node?.type === "group" ? node.children : [];
}

export function leavesOf(asset: VectorAsset, id: string): Leaf[] {
  const node = asset.nodes[id];
  if (!node) return [];
  if (node.type !== "group") return [node];
  return node.children.flatMap((child) => leavesOf(asset, child));
}

/** What is painted by its own colours: shapes, and groups that show one combined outline. */
export function paintedOf(asset: VectorAsset, id: string): VectorNode[] {
  const node = asset.nodes[id];
  if (!node) return [];
  if (node.type !== "group" || node.combine) return [node];
  return node.children.flatMap((child) => paintedOf(asset, child));
}

/** Turns a node into an ordinary path; it no longer remembers the numbers it was drawn from. */
export function asPath(node: Leaf): PathNode {
  const { live: _, ...path } = toPathNode(node);
  return path;
}

const subtree = (asset: VectorAsset, id: string): string[] => {
  const node = asset.nodes[id];
  if (!node) return [];
  return [id, ...(node.type === "group" ? node.children.flatMap((c) => subtree(asset, c)) : [])];
};

/** Transform from a node's parent space to the artwork. */
export function parentMatrix(asset: VectorAsset, id: string): Matrix {
  const parent = parentOf(asset, id);
  if (parent === null) return IDENTITY;
  return multiply(parentMatrix(asset, parent), matrixOf(asset.nodes[parent]?.transform));
}

export function nodeBounds(asset: VectorAsset, id: string): Rect | null {
  const node = asset.nodes[id];
  return node ? bounds(node, asset, parentMatrix(asset, id)) : null;
}

export const selectionBounds = (asset: VectorAsset, ids: readonly string[]) =>
  unionRects(ids.flatMap((id) => nodeBounds(asset, id) ?? []));

const withNodes = (asset: VectorAsset, patch: VectorAsset["nodes"]): VectorAsset => ({
  ...asset,
  nodes: { ...asset.nodes, ...patch },
});

function withChildren(asset: VectorAsset, parent: string | null, list: string[]): VectorAsset {
  if (parent === null) return { ...asset, rootIds: list };
  const node = asset.nodes[parent];
  return node?.type === "group"
    ? withNodes(asset, { [parent]: { ...node, children: list } })
    : asset;
}

export function addNode(
  asset: VectorAsset,
  node: VectorNode,
  parent: string | null = null,
): VectorAsset {
  return withChildren(withNodes(asset, { [node.id]: node }), parent, [
    ...childrenOf(asset, parent),
    node.id,
  ]);
}

export function removeNodes(asset: VectorAsset, ids: readonly string[]): VectorAsset {
  const gone = new Set(ids.flatMap((id) => subtree(asset, id)));
  const nodes: VectorAsset["nodes"] = {};
  for (const [id, node] of Object.entries(asset.nodes)) {
    if (gone.has(id)) continue;
    nodes[id] =
      node.type === "group"
        ? { ...node, children: node.children.filter((c) => !gone.has(c)) }
        : node;
  }
  return { ...asset, nodes, rootIds: asset.rootIds.filter((id) => !gone.has(id)) };
}

export function duplicateNodes(
  asset: VectorAsset,
  ids: readonly string[],
  offset: Point,
  newId: () => string = () => createId("v"),
): Result {
  let next = asset;
  const copies: string[] = [];
  for (const id of ids) {
    const map = new Map(subtree(asset, id).map((old) => [old, newId()]));
    const added: VectorAsset["nodes"] = {};
    for (const [old, fresh] of map) {
      const node = asset.nodes[old] as VectorNode;
      added[fresh] =
        node.type === "group"
          ? { ...node, id: fresh, children: node.children.map((c) => map.get(c)!) }
          : { ...node, id: fresh };
    }
    const root = map.get(id)!;
    const parent = parentOf(asset, id);
    next = withChildren(withNodes(next, added), parent, [...childrenOf(next, parent), root]);
    copies.push(root);
  }
  return { asset: transformNodes(next, copies, translation(offset.x, offset.y)), ids: copies };
}

/**
 * Applies `matrix` (in artwork coordinates) to the nodes. Where the result cannot be written as
 * move, rotate and scale (a skew), the shape is turned into a path that holds it exactly.
 */
export function transformNodes(
  asset: VectorAsset,
  ids: readonly string[],
  matrix: Matrix,
): VectorAsset {
  let next = asset;
  for (const id of ids) {
    const parent = parentMatrix(next, id);
    const inverse = invert(parent);
    if (!inverse) continue;
    next = applyLocal(next, id, multiply(inverse, multiply(matrix, parent)));
  }
  return next;
}

/** Puts `matrix` in front of a node's own transform (both in its parent's space). */
function applyLocal(asset: VectorAsset, id: string, matrix: Matrix): VectorAsset {
  const node = asset.nodes[id];
  if (!node) return asset;
  const combined = multiply(matrix, matrixOf(node.transform));
  const transform = decompose(combined);
  // Shapes with numbers of their own take on the new size, so corners and strokes keep theirs.
  if (transform && node.type !== "group" && liveOf(node)) {
    const old = node.transform;
    const sx = Math.abs(transform.scaleX);
    const sy = Math.abs(transform.scaleY);
    const changed =
      Math.abs(sx - Math.abs(old?.scaleX ?? 1)) > 1e-9 ||
      Math.abs(sy - Math.abs(old?.scaleY ?? 1)) > 1e-9;
    if (changed) {
      const { transform: _old, ...rest } = node;
      const baked = bakeNode(rest as Leaf, scaling(sx, sy));
      return applyLocal(
        withNodes(asset, { [id]: baked }),
        id,
        multiply(combined, scaling(1 / sx, 1 / sy)),
      );
    }
  }
  if (transform) {
    const identity =
      !transform.x &&
      !transform.y &&
      !transform.rotate &&
      transform.scaleX === 1 &&
      transform.scaleY === 1;
    const { transform: _old, ...rest } = node;
    return withNodes(asset, {
      [id]: (identity ? rest : { ...rest, transform }) as VectorNode,
    });
  }
  if (node.type === "group" && !node.combine) {
    const { transform: _old, ...rest } = node;
    const { blend } = node;
    // The line of a blend is in the group's coordinates, like its shapes.
    const spine =
      blend?.spine && serializePath(transformSegments(parsePath(blend.spine), combined));
    let next = withNodes(asset, {
      [id]: { ...rest, ...(spine && { blend: { ...blend, spine } }) } as VectorNode,
    });
    for (const child of node.children) next = applyLocal(next, child, combined);
    return next;
  }
  if (node.type === "group") return asset;
  const { transform: _old, ...path } = asPath(node);
  return withNodes(asset, {
    [id]: { ...path, d: serializePath(transformSegments(parsePath(path.d), combined)) },
  });
}

export function groupNodes(
  asset: VectorAsset,
  ids: readonly string[],
  groupId: string = createId("v"),
): Result {
  const parent = parentOf(asset, ids[0] ?? "");
  const siblings = childrenOf(asset, parent);
  const members = siblings.filter((id) => ids.includes(id));
  if (members.length < 2) return { asset, ids: [...ids] };
  const at = siblings.indexOf(members.at(-1)!) - (members.length - 1);
  const list = siblings.filter((id) => !members.includes(id));
  list.splice(at, 0, groupId);
  const grouped = withNodes(asset, {
    [groupId]: { id: groupId, type: "group", children: members },
  });
  return { asset: withChildren(grouped, parent, list), ids: [groupId] };
}

export function ungroupNodes(asset: VectorAsset, ids: readonly string[]): Result {
  let next = asset;
  const out: string[] = [];
  for (const id of ids) {
    const group = next.nodes[id];
    if (group?.type !== "group") {
      out.push(id);
      continue;
    }
    if (group.repeat) next = expandRepeat(next, id);
    const members = childrenOf(next, id);
    const matrix = matrixOf(group.transform);
    for (const child of members) {
      next = applyLocal(next, child, matrix);
      // Paint and visibility set on the group move to the children that do not set their own.
      const node = next.nodes[child] as VectorNode;
      const inherited: Record<string, unknown> = {};
      for (const key of [
        "fill",
        "stroke",
        "strokeWidth",
        "strokeLinecap",
        "strokeLinejoin",
        "fillRule",
        "hidden",
      ] as const) {
        // A combined group's paint is its own; the shapes inside kept theirs.
        if (group.combine) continue;
        if (group[key] !== undefined && node[key] === undefined) inherited[key] = group[key];
      }
      if (group.opacity !== undefined) inherited.opacity = group.opacity * (node.opacity ?? 1);
      next = withNodes(next, { [child]: { ...node, ...inherited } as VectorNode });
    }
    const parent = parentOf(next, id);
    const list = [...childrenOf(next, parent)];
    list.splice(list.indexOf(id), 1, ...members);
    next = withChildren(next, parent, list);
    const { [id]: _gone, ...nodes } = next.nodes;
    next = { ...next, nodes };
    out.push(...members);
  }
  return { asset: next, ids: out };
}

/** The copies of a repeating group as real, separate groups inside it. */
export function expandRepeat(asset: VectorAsset, id: string): VectorAsset {
  const group = asset.nodes[id];
  if (group?.type !== "group" || !group.repeat) return asset;
  const matrices = copyMatrices(group, asset);
  const { repeat: _, ...plain } = group;
  const nodes: VectorAsset["nodes"] = { ...asset.nodes };
  const children: string[] = [];
  matrices.forEach((matrix, i) => {
    const map = new Map(
      group.children.flatMap((c) => subtree(asset, c)).map((old) => [old, i ? createId("v") : old]),
    );
    for (const [old, fresh] of map) {
      const node = asset.nodes[old] as VectorNode;
      nodes[fresh] =
        node.type === "group"
          ? { ...node, id: fresh, children: node.children.map((c) => map.get(c)!) }
          : { ...node, id: fresh };
    }
    const members = group.children.map((c) => map.get(c)!);
    const opacity = copyOpacity(group, i, matrices.length);
    const transform = decompose(matrix);
    const copy = createId("v");
    nodes[copy] = {
      id: copy,
      type: "group",
      children: members,
      ...(transform && i > 0 && { transform }),
      ...(opacity < 1 && { opacity }),
    };
    children.push(copy);
  });
  nodes[id] = { ...plain, children };
  return { ...asset, nodes };
}

export type Repeat = NonNullable<Extract<VectorNode, { type: "group" }>["repeat"]>;

/** Repeats the selection as a whole; its copies follow every later change to the original. */
export function setRepeat(
  asset: VectorAsset,
  ids: readonly string[],
  repeat: Repeat | null,
): Result {
  const only = ids.length === 1 ? asset.nodes[ids[0]!] : undefined;
  if (only?.type === "group" && !only.combine) {
    const { repeat: _, ...rest } = only;
    return {
      asset: withNodes(asset, { [only.id]: repeat ? { ...rest, repeat } : rest }),
      ids: [only.id],
    };
  }
  if (!repeat || ids.length === 0) return { asset, ids: [...ids] };
  const id = createId("v");
  const parent = parentOf(asset, ids[0]!);
  const siblings = childrenOf(asset, parent);
  const members = siblings.filter((s) => ids.includes(s));
  const list = siblings.flatMap((s) =>
    s === members.at(-1) ? [id] : members.includes(s) ? [] : [s],
  );
  const next = withNodes(asset, { [id]: { id, type: "group", children: members, repeat } });
  return { asset: withChildren(next, parent, list), ids: [id] };
}

/** Later siblings are drawn on top. */
export function reorder(asset: VectorAsset, ids: readonly string[], mode: ZOrder): VectorAsset {
  const parent = parentOf(asset, ids[0] ?? "");
  let list = [...childrenOf(asset, parent)];
  const moving = list.filter((id) => ids.includes(id));
  if (mode === "front" || mode === "back") {
    const rest = list.filter((id) => !ids.includes(id));
    list = mode === "front" ? [...rest, ...moving] : [...moving, ...rest];
  } else {
    const step = mode === "forward" ? 1 : -1;
    for (const id of step === 1 ? [...moving].reverse() : moving) {
      const at = list.indexOf(id);
      const to = at + step;
      if (to < 0 || to >= list.length || ids.includes(list[to]!)) continue;
      list.splice(at, 1);
      list.splice(to, 0, id);
    }
  }
  return withChildren(asset, parent, list);
}

function moveTo(asset: VectorAsset, ids: string[], from: Rect[], to: Rect[]): VectorAsset {
  return ids.reduce(
    (next, id, i) =>
      transformNodes(next, [id], translation(to[i]!.x - from[i]!.x, to[i]!.y - from[i]!.y)),
    asset,
  );
}

const measured = (asset: VectorAsset, ids: readonly string[]) => {
  const found = ids.flatMap((id) => {
    const rect = nodeBounds(asset, id);
    return rect ? [{ id, rect }] : [];
  });
  return { ids: found.map((f) => f.id), rects: found.map((f) => f.rect) };
};

/** One item is aligned to the artwork's frame, several to their common bounds. */
export function alignNodes(
  asset: VectorAsset,
  ids: readonly string[],
  mode: AlignMode,
): VectorAsset {
  const m = measured(asset, ids);
  const [x, y, width, height] = asset.viewBox;
  const frame = m.ids.length === 1 ? { x, y, width, height } : undefined;
  return moveTo(asset, m.ids, m.rects, alignRects(m.rects, mode, frame));
}

export function distributeNodes(
  asset: VectorAsset,
  ids: readonly string[],
  axis: "horizontal" | "vertical",
): VectorAsset {
  const m = measured(asset, ids);
  return moveTo(asset, m.ids, m.rects, distributeRects(m.rects, axis));
}

export function convertToPath(asset: VectorAsset, ids: readonly string[]): VectorAsset {
  const patch: VectorAsset["nodes"] = {};
  for (const leaf of ids.flatMap((id) => leavesOf(asset, id))) patch[leaf.id] = asPath(leaf);
  return withNodes(asset, patch);
}

export type StylePatch = {
  [K in
    | "fill"
    | "fillGradient"
    | "stroke"
    | "strokeWidth"
    | "strokeLinecap"
    | "strokeLinejoin"
    | "fillRule"
    | "strokeDash"
    | "strokeStart"
    | "strokeEnd"
    | "strokeEndSize"
    | "strokeTaper"
    | "strokeProfile"
    | "brush"
    | "opacity"
    | "hidden"
    | "name"]?: VectorNode[K] | undefined;
};

/**
 * Sets properties. Paint and line settings on a group go to its shapes, so that what is chosen is
 * what shows; opacity, visibility and name stay on the node itself.
 */
export function setStyle(
  asset: VectorAsset,
  ids: readonly string[],
  patch: StylePatch,
): VectorAsset {
  const own = new Set(["opacity", "hidden", "name"]);
  const nodes: VectorAsset["nodes"] = {};
  const write = (id: string, keys: [string, unknown][]) => {
    const node = { ...(nodes[id] ?? asset.nodes[id]) } as Record<string, unknown>;
    for (const [key, value] of keys) {
      if (value === undefined) delete node[key];
      else node[key] = value;
    }
    nodes[id] = node as VectorNode;
  };
  const entries = Object.entries(patch);
  const isGroup = (id: string) => {
    const node = asset.nodes[id];
    return node?.type === "group" && !node.combine;
  };
  for (const id of ids) {
    write(
      id,
      entries.filter(([key]) => own.has(key) || !isGroup(id)),
    );
    if (!isGroup(id)) continue;
    const paint = entries.filter(([key]) => !own.has(key));
    for (const leaf of paintedOf(asset, id)) write(leaf.id, paint);
    write(
      id,
      paint.map(([key]) => [key, undefined]),
    );
  }
  return withNodes(asset, nodes);
}

// ── anchors ──────────────────────────────────────────────────────────────────

export const anchorsOf = (node: Leaf): SubPath[] => toAnchors(parsePath(toPathNode(node).d));

export function withAnchors(
  asset: VectorAsset,
  id: string,
  subpaths: readonly SubPath[],
): VectorAsset {
  const node = asset.nodes[id];
  if (!node || node.type === "group") return asset;
  const usable = subpaths.filter((s) => s.anchors.length > 1);
  if (usable.length === 0) return removeNodes(asset, [id]);
  return withNodes(asset, { [id]: { ...asPath(node), d: serializePath(fromAnchors(usable)) } });
}

/** Adds a point halfway along the side that leaves the given anchor. */
export function addPointAfter(
  subpaths: readonly SubPath[],
  subpath: number,
  anchor: number,
): SubPath[] {
  const path = subpaths[subpath];
  if (!path) return [...subpaths];
  const sides = path.closed ? path.anchors.length : path.anchors.length - 1;
  return insertPoint(subpaths, subpath, Math.max(0, Math.min(anchor, sides - 1)), 0.5);
}

/** A path drawn with the pen: points with optional curve handles. */
export function penPath(anchors: readonly Anchor[], closed: boolean): string {
  return serializePath(fromAnchors([{ anchors: [...anchors], closed }]));
}

/** A point of the node's own coordinates, in artwork coordinates. */
export const toArtwork = (asset: VectorAsset, id: string, p: Point): Point =>
  applyMatrix(multiply(parentMatrix(asset, id), matrixOf(asset.nodes[id]?.transform)), p);

export function toLocal(asset: VectorAsset, id: string, p: Point): Point {
  const inverse = invert(multiply(parentMatrix(asset, id), matrixOf(asset.nodes[id]?.transform)));
  return inverse ? applyMatrix(inverse, p) : p;
}

/** How many elements of the project show this asset (component instances included). */
export function assetUses(
  doc: {
    nodes: Record<string, { props: object }>;
  },
  assetId: string,
): number {
  let uses = 0;
  for (const node of Object.values(doc.nodes)) {
    const props = node.props as {
      assetId?: string | null;
      overrides?: Record<string, { assetId?: string | null }>;
      icon?: { assetId: string };
    };
    if (props.assetId === assetId || props.icon?.assetId === assetId) uses++;
    for (const override of Object.values(props.overrides ?? {})) {
      if (override.assetId === assetId) uses++;
    }
  }
  return uses;
}
