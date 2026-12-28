/**
 * The areas that overlapping shapes cut each other into, and building new shapes out of them.
 * Imported as `@rune/graphics/regions`, because it needs the geometry library.
 */
import { createId, type IdFactory, type VectorAsset, type VectorNode } from "@rune/document";
import { FillRule, PathBoolean, PathBooleanOperation, pathFromPathData } from "path-bool";
import {
  combine,
  covers,
  insidePoint,
  type Leaf,
  type Outline,
  operand,
  PAINT_KEYS,
  pathData,
} from "./boolean.ts";
import { parsePath, type Segment, serializePath } from "./path.ts";
import { flattenPath } from "./path-tools.ts";

export interface Region {
  /** In the coordinates of the shapes' parent, to be filled with the even-odd rule. */
  d: string;
  /** The shapes that lie here, bottom first. None for a gap that shapes enclose. */
  members: string[];
}
export const MAX_REGION_SHAPES = 60;

export type RegionsResult = { ok: true; regions: Region[] } | { ok: false; reason: string };

const areaOf = (points: readonly { x: number; y: number }[]) =>
  Math.abs(
    points.reduce((sum, p, i) => {
      const q = points[(i + 1) % points.length] as typeof p;
      return sum + p.x * q.y - q.x * p.y;
    }, 0) / 2,
  );

const loopsOf = (d: string): Segment[][] => {
  const loops: Segment[][] = [];
  for (const segment of parsePath(d)) {
    if (segment.type === "M") loops.push([]);
    loops.at(-1)?.push(segment);
  }
  return loops;
};

/** Without the hair-thin leftovers that shapes with a common edge can leave behind. */
function cleaned(d: string, least: number): string {
  return loopsOf(d)
    .filter((loop) => areaOf(flattenPath(loop, 8)[0]?.points ?? []) > least)
    .map(serializePath)
    .join("");
}

const boxOf = (outlines: readonly Outline[]) => {
  const all = outlines.flatMap((o) => flattenPath(parsePath(o.d), 8).flatMap((l) => l.points));
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  // Not spread into Math.min: a detailed drawing has more points than a call takes arguments.
  const least = (list: number[]) => list.reduce((a, b) => Math.min(a, b), Number.POSITIVE_INFINITY);
  const most = (list: number[]) => list.reduce((a, b) => Math.max(a, b), Number.NEGATIVE_INFINITY);
  return { x: least(xs), y: least(ys), right: most(xs), bottom: most(ys) };
};

function gather(asset: VectorAsset, ids: readonly string[]) {
  const parent = Object.values(asset.nodes).find(
    (n) => n.type === "group" && n.children.includes(ids[0] as string),
  );
  const siblings = parent?.type === "group" ? parent.children : asset.rootIds;
  const found = siblings
    .filter((id) => ids.includes(id))
    .flatMap((id) => {
      const o = operand(asset, id);
      return o ? [{ id, ...o }] : [];
    });
  const box = boxOf(found.map((o) => o.outline));
  const size = Math.max(box.right - box.x, box.bottom - box.y, 1e-3);
  return { parent, siblings, found, box, size, least: size * size * 1e-7 };
}

/** Every area of the given sibling shapes. Lines have none and are left alone. */
export function regionsOf(asset: VectorAsset, ids: readonly string[]): RegionsResult {
  const { found, box, size, least } = gather(asset, ids);
  if (found.length === 0) return { ok: false, reason: "Select closed shapes. Lines have no area" };
  if (found.length > MAX_REGION_SHAPES) {
    return { ok: false, reason: `Select at most ${MAX_REGION_SHAPES} shapes` };
  }
  // A sheet below everything: what only it covers is the outside, or a gap between the shapes.
  const [l, t] = [box.x - size, box.y - size];
  const [r, b] = [box.right + size, box.bottom + size];
  const sheet: Outline = { d: `M${l} ${t}L${r} ${t}L${r} ${b}L${l} ${b}Z`, rule: FillRule.NonZero };
  try {
    const pieces = new PathBoolean(
      [sheet, ...found.map((o) => o.outline)].map((o) => ({
        path: pathFromPathData(o.d),
        fillRule: o.rule,
      })),
    ).get(PathBooleanOperation.Fracture);
    const regions = pieces.flatMap((piece): Region[] => {
      const d = cleaned(pathData([piece]), least);
      const at = d && insidePoint(d);
      if (!at) return [];
      const members = found.filter((o) => covers(o.outline, at)).map((o) => o.id);
      if (members.length === 0) {
        const edge = boxOf([{ d, rule: FillRule.EvenOdd }]);
        if (edge.x < box.x - size / 2) return [];
      }
      return [{ d, members }];
    });
    return { ok: true, regions };
  } catch {
    return { ok: false, reason: "These shapes are too complex to divide" };
  }
}

export type BuildResult =
  | {
      ok: true;
      asset: VectorAsset /** The shape made, and what is left of the others. */;
      ids: string[];
      made: string | null;
    }
  | { ok: false; reason: string };

/**
 * Unites the chosen areas into one shape, or removes them. Shapes that lie there lose the area;
 * all others stay exactly as they are. The new shape has the paint that was on top where the
 * choice began.
 */
export function buildFrom(
  asset: VectorAsset,
  ids: readonly string[],
  chosen: readonly Region[],
  mode: "unite" | "remove",
  newId: IdFactory = createId,
): BuildResult {
  const { parent, siblings, found, least } = gather(asset, ids);
  const first = chosen[0];
  if (!first || found.length === 0) return { ok: false, reason: "Choose an area first" };
  try {
    const parts = chosen.map((c): Outline => ({ d: c.d, rule: FillRule.EvenOdd }));
    const area: Outline = {
      d: cleaned(pathData(combine(parts, "union")), least),
      rule: FillRule.EvenOdd,
    };
    if (!area.d) return { ok: false, reason: "Choose an area first" };
    const touched = new Set(chosen.flatMap((c) => c.members));
    const nodes = { ...asset.nodes };
    const drop = (id: string) => {
      const node = nodes[id];
      if (node?.type === "group") for (const child of node.children) drop(child);
      delete nodes[id];
    };
    const shape = (id: string, paint: Leaf, d: string): VectorNode => {
      const node: Record<string, unknown> = { id, type: "path", d, fillRule: "evenodd" };
      for (const key of ["name", ...PAINT_KEYS] as const) {
        if (paint[key] !== undefined) node[key] = paint[key];
      }
      return node as VectorNode;
    };
    const gone = new Set<string>();
    for (const o of found) {
      if (!touched.has(o.id)) continue;
      const left = cleaned(pathData(combine([o.outline, area], "subtract")), least);
      drop(o.id);
      if (left) nodes[o.id] = shape(o.id, o.paint, left);
      else gone.add(o.id);
    }
    let made: string | null = null;
    // A gap belongs to nobody, so the new shape goes on top of all of them.
    const above = [...found].reverse().find((o) => touched.size === 0 || touched.has(o.id));
    if (mode === "unite" && above) {
      const from = first.members.at(-1) ?? above.id;
      const paint = (found.find((o) => o.id === from) ?? above).paint;
      made = newId("v");
      nodes[made] = shape(made, paint, area.d);
    }
    const list = siblings.flatMap((id) => [
      ...(gone.has(id) ? [] : [id]),
      ...(made && id === above?.id ? [made] : []),
    ]);
    if (parent?.type === "group") nodes[parent.id] = { ...parent, children: list };
    const kept = found.map((o) => o.id).filter((id) => !gone.has(id));
    return {
      ok: true,
      made,
      ids: list.filter((id) => id === made || kept.includes(id)),
      asset: { ...asset, nodes, rootIds: parent ? asset.rootIds : list },
    };
  } catch {
    return { ok: false, reason: "These areas could not be combined" };
  }
}
