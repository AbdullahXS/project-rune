/** The artwork as React SVG elements, with a wider invisible outline behind thin strokes. */
import { isTokenRef, type VectorAsset, type VectorNode, type VisualDNA } from "@rune/document";
import { type ElementNode, element, serializePath, shapeSegments } from "@rune/graphics";
import { useMemo } from "react";
import { VectorContent } from "../canvas/VectorSvg.tsx";

export function colorOf(dna: VisualDNA, paint: VectorNode["fill"], fallback: string): string {
  if (paint === undefined) return fallback;
  if (isTokenRef(paint)) return dna.color[paint.token.replace(/^color\./, "")]?.value ?? fallback;
  return paint;
}

export function Artwork({
  asset,
  dna,
  hitWidth,
}: {
  asset: VectorAsset;
  dna: VisualDNA;
  /** Width of the invisible outline that makes thin shapes easy to click, in screen pixels. */
  hitWidth: number;
}) {
  const options = useMemo(
    () => ({
      resolveColor: (path: string) => dna.color[path.replace(/^color\./, "")]?.value,
      annotate: (node: VectorNode, el: ElementNode): ElementNode => {
        const { transform, ...rest } = el.attrs;
        const d = node.type === "group" ? node.combine?.d : serializePath(shapeSegments(node));
        if (!d) return element(el.tag, { ...el.attrs, "data-vid": node.id }, el.children);
        return element("g", { "data-vid": node.id, ...(transform && { transform }) }, [
          element("path", {
            d,
            fill: "none",
            stroke: "transparent",
            "stroke-width": String(hitWidth),
            "stroke-dasharray": "none",
            "vector-effect": "non-scaling-stroke",
            "pointer-events": "stroke",
          }),
          element(el.tag, rest, el.children),
        ]);
      },
    }),
    [dna, hitWidth],
  );
  // In the editor one unit is one pixel of the page, so no outline needs to resist stretching.
  const shown = useMemo<VectorAsset>(
    () => (asset.origin === "drawn" ? { ...asset, origin: "generated" } : asset),
    [asset],
  );
  const rounded = asset.origin !== "imported" ? "round" : undefined;
  return (
    <g strokeLinecap={rounded} strokeLinejoin={rounded}>
      <VectorContent asset={shown} {...options} />
    </g>
  );
}
