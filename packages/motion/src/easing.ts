export type Handle = readonly [number, number];

/** Named curves for a segment: its two handles. They stay editable once applied. */
export const EASINGS = {
  linear: { label: "Linear", out: [0, 0], in: [1, 1] },
  easy: { label: "Easy ease", out: [0.33, 0], in: [0.67, 1] },
  in: { label: "Ease in", out: [0.55, 0], in: [1, 0.45] },
  out: { label: "Ease out", out: [0, 0.55], in: [0.45, 1] },
  strong: { label: "Strong", out: [0.83, 0], in: [0.17, 1] },
  expoOut: { label: "Settle", out: [0.16, 1], in: [0.3, 1] },
  expoIn: { label: "Launch", out: [0.7, 0], in: [0.84, 0] },
  anticipate: { label: "Anticipate", out: [0.36, -0.4], in: [0.4, 1] },
  overshoot: { label: "Overshoot", out: [0.34, 1.56], in: [0.64, 1] },
} as const satisfies Record<string, { label: string; out: Handle; in: Handle }>;
export type EasingName = keyof typeof EASINGS;

const axis = (a: number, b: number, s: number) => {
  const r = 1 - s;
  return 3 * r * r * s * a + 3 * r * s * s * b + s * s * s;
};

/** Progress (may leave 0–1) at `x` in 0–1 of the curve 0,0 → `out` → `into` → 1,1. */
export function ease(out: Handle, into: Handle, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (out[0] === out[1] && into[0] === into[1]) return x;
  // x(s) rises steadily because both handles lie within 0–1, so bisection always converges;
  // Newton's method first, because it needs far fewer steps where the curve is not flat.
  let s = x;
  for (let i = 0; i < 6; i++) {
    const error = axis(out[0], into[0], s) - x;
    if (Math.abs(error) < 1e-9) return axis(out[1], into[1], s);
    const r = 1 - s;
    const slope = 3 * r * r * out[0] + 6 * r * s * (into[0] - out[0]) + 3 * s * s * (1 - into[0]);
    if (slope < 1e-4) break;
    const next = s - error / slope;
    if (next < 0 || next > 1) break;
    s = next;
  }
  if (Math.abs(axis(out[0], into[0], s) - x) > 1e-7) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 48; i++) {
      s = (lo + hi) / 2;
      if (axis(out[0], into[0], s) < x) lo = s;
      else hi = s;
    }
  }
  return axis(out[1], into[1], s);
}

/** Steepness of a side whose handle lies on its key: towards the other handle, else straight. */
const slopeOf = (dx: number, dy: number, dx2: number, dy2: number) =>
  dx > 1e-6 ? dy / dx : dx2 > 1e-6 ? dy2 / dx2 : 1;

/** Progress per share of the segment's time at `x`: 1 throughout for a linear segment. */
export function easeSpeed(out: Handle, into: Handle, x: number): number {
  if (x <= 0) return slopeOf(out[0], out[1], into[0], into[1]);
  if (x >= 1) return slopeOf(1 - into[0], 1 - into[1], 1 - out[0], 1 - out[1]);
  if (out[0] === out[1] && into[0] === into[1]) return 1;
  let lo = 0;
  let hi = 1;
  let s = x;
  for (let i = 0; i < 40; i++) {
    if (axis(out[0], into[0], s) < x) lo = s;
    else hi = s;
    s = (lo + hi) / 2;
  }
  const r = 1 - s;
  const slope = (a: number, b: number) => 3 * r * r * a + 6 * r * s * (b - a) + 3 * s * s * (1 - b);
  return slope(out[1], into[1]) / Math.max(1e-6, slope(out[0], into[0]));
}
