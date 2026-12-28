/** Setting the widths of a line point by point. Pure: each returns a new asset or list. */
import type { StrokeProfile, VectorAsset, VectorNode, WidthPoint } from "@rune/document";
import { sortedProfile } from "@rune/graphics";

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const round = (n: number) => Math.round(n * 1e4) / 1e4;

const tidy = (p: WidthPoint): WidthPoint => ({
  at: round(clamp(p.at, 0, 1)),
  left: round(clamp(p.left, 0, 20)),
  right: round(clamp(p.right, 0, 20)),
});

/** Puts a point into the list (at `index`, or as a new one). Returns where it ended up. */
export function putWidth(
  profile: StrokeProfile,
  index: number | null,
  point: WidthPoint,
): { profile: StrokeProfile; index: number } {
  const next = tidy(point);
  const rest = sortedProfile(profile).filter((_, i) => i !== index);
  const all = sortedProfile([...rest, next]);
  return { profile: all, index: all.indexOf(next) };
}

/** Takes a point out. The last one leaves an even line. */
export function dropWidth(profile: StrokeProfile, index: number): StrokeProfile | null {
  const rest = sortedProfile(profile).filter((_, i) => i !== index);
  return rest.length > 0 ? rest : null;
}

/** Widths replace the simpler taper. */
export function withProfile(
  asset: VectorAsset,
  id: string,
  profile: StrokeProfile | null,
): VectorAsset {
  const node = asset.nodes[id];
  if (!node) return asset;
  const { strokeTaper: _taper, strokeProfile: _old, ...rest } = node;
  const next = { ...rest, ...(profile && { strokeProfile: profile }) } as VectorNode;
  return { ...asset, nodes: { ...asset.nodes, [id]: next } };
}

export const hasLine = (node: VectorNode | undefined): boolean =>
  node !== undefined &&
  node.type !== "group" &&
  node.stroke !== undefined &&
  node.stroke !== "none" &&
  (node.strokeWidth ?? 1) > 0;

export type WidthPart = "left" | "right" | "middle";

/** What a key does to a width point, or null when it means something else. */
export function widthByKey(
  profile: StrokeProfile,
  index: number,
  part: WidthPart,
  e: { key: string; shiftKey: boolean },
): { profile: StrokeProfile | null; index: number | null; label: string; key?: string } | null {
  const point = profile[index];
  if (!point) return null;
  if (e.key === "Delete" || e.key === "Backspace") {
    return { profile: dropWidth(profile, index), index: null, label: "Delete width point" };
  }
  const along = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
  const wide = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
  if (!along && !wide) return null;
  const by = wide * (e.shiftKey ? 0.25 : 0.05);
  const next = {
    at: point.at + along * (e.shiftKey ? 0.1 : 0.01),
    left: part === "right" ? point.left : point.left + by,
    right: part === "left" ? point.right : point.right + by,
  };
  return { ...putWidth(profile, index, next), label: "Change line width", key: "width-key" };
}
