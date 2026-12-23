/** Keeps the element on the page as large as the artwork inside it, without moving the artwork. */
import type { Operation, RuneDocument, VectorAsset } from "@rune/document";
import { assetBounds, fitAsset } from "@rune/graphics";
import { assetUses } from "./model.ts";

/** Pixels per unit of the artwork, and where its frame starts inside the element. */
export function placementOf(asset: VectorAsset, width: number, height: number) {
  const [, , w, h] = asset.viewBox;
  const scale = Math.min(width / (w || 1), height / (h || 1));
  return { scale, x: (width - w * scale) / 2, y: (height - h * scale) / 2 };
}

/**
 * Operations that store `asset` with a frame around everything it shows. Only for elements with a
 * fixed size that are not turned; others keep their frame and let the artwork stand out of it.
 */
export function framed(
  doc: RuneDocument,
  nodeId: string,
  asset: VectorAsset,
  size: { width: number; height: number } | null,
): { asset: VectorAsset; ops: Operation[] } {
  const same = { asset, ops: [] };
  const style = doc.nodes[nodeId]?.style.base;
  const area = assetBounds(asset);
  if (!style || !area || !size || asset.origin === "imported") return same;
  if (typeof style.width !== "number" || typeof style.height !== "number") return same;
  if (style.transform?.rotate || assetUses(doc, asset.id) > 1) return same;
  const [x, y, w, h] = asset.viewBox;
  const off = Math.max(
    Math.abs(area.x - x),
    Math.abs(area.y - y),
    Math.abs(area.x + area.width - x - w),
    Math.abs(area.y + area.height - y - h),
  );
  if (off < 0.01 || area.width < 0.5 || area.height < 0.5) return same;
  const at = placementOf(asset, size.width, size.height);
  const round = (n: number) => Math.round(n * 100) / 100;
  const width = round(area.width * at.scale);
  const height = round(area.height * at.scale);
  const next: VectorAsset = { ...asset, viewBox: [area.x, area.y, area.width, area.height] };
  const moved = {
    ...(typeof style.left === "number" && {
      left: round(style.left + at.x + (area.x - x) * at.scale),
    }),
    ...(typeof style.top === "number" && {
      top: round(style.top + at.y + (area.y - y) * at.scale),
    }),
  };
  return {
    asset: asset.origin === "drawn" ? fitAsset(next, width, height) : next,
    ops: [
      {
        type: "node.updateStyle",
        params: { nodeId, target: "base", set: { width, height, ...moved }, unset: [] },
      },
    ],
  };
}
