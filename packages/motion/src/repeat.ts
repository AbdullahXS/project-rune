import type { Vec2 } from "@rune/document";
import { type Matrix, transformMatrix } from "./matrix.ts";

/** Copies of a shape. A part of a copy (2.4 copies) shows as a last one that is still fading in. */
export function repeatCopies(r: {
  copies: number;
  offset: number;
  position: Vec2;
  scale: Vec2;
  rotation: number;
  fade: number;
}): { matrix: Matrix; opacity: number }[] {
  const count = Math.ceil(r.copies - 1e-6);
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const step = i + r.offset;
    // A mirrored step has no value between two copies, so its size and its sign are kept apart.
    const grow = (s: number) =>
      Math.abs(s) ** step * (s < 0 && Math.round(step) % 2 !== 0 ? -1 : 1);
    const share = count > 1 ? i / (count - 1) : 0;
    return {
      matrix: transformMatrix({
        anchor: [0, 0],
        position: [r.position[0] * step, r.position[1] * step],
        scale: [grow(r.scale[0]), grow(r.scale[1])],
        rotation: r.rotation * step,
      }),
      opacity: (1 + (r.fade - 1) * share) * Math.min(1, r.copies - i),
    };
  }).filter(({ matrix }) => matrix.every(Number.isFinite));
}
