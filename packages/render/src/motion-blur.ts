import type { Vec2 } from "@rune/document";

/**
 * How many moments of the open shutter a layer needs: about one per output pixel it travels.
 * `probes` are the layer's corners, in output pixels, at evenly spaced moments.
 */
export function sampleCount(probes: Vec2[][], limit: number, changes = false): number {
  if (limit < 2) return 1;
  let travel = 0;
  const corners = probes[0]?.length ?? 0;
  for (let c = 0; c < corners; c++) {
    let path = 0;
    for (let i = 1; i < probes.length; i++) {
      const a = probes[i - 1]?.[c];
      const b = probes[i]?.[c];
      if (a && b) path += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    travel = Math.max(travel, path);
  }
  const moved = travel < 0.5 ? 1 : Math.ceil(travel) + 1;
  return Math.min(limit, Math.max(moved, changes ? 8 : 1));
}

/** Moments spread evenly over a shutter centred on `time`. */
export const shutterTimes = (time: number, shutter: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) => time + ((i + 0.5) / count - 0.5) * shutter);
