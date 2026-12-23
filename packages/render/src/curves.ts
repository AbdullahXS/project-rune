import type { CurvePoints } from "@rune/document";

/** A monotone cubic through the points: smooth, and it never overshoots between them. */
export function curveFunction(points: CurvePoints): (x: number) => number {
  const n = points.length;
  const x = points.map((p) => p[0]);
  const y = points.map((p) => p[1]);
  const slope = Array.from({ length: n - 1 }, (_, i) => {
    const run = (x[i + 1] as number) - (x[i] as number);
    return ((y[i + 1] as number) - (y[i] as number)) / run;
  });
  const m = x.map((_, i) => {
    const a = slope[i - 1];
    const b = slope[i];
    if (a === undefined) return b ?? 0;
    if (b === undefined) return a;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (at) => {
    if (at <= (x[0] as number)) return y[0] as number;
    if (at >= (x[n - 1] as number)) return y[n - 1] as number;
    let i = 0;
    while (at > (x[i + 1] as number)) i++;
    const h = (x[i + 1] as number) - (x[i] as number);
    const t = (at - (x[i] as number)) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const v =
      (2 * t3 - 3 * t2 + 1) * (y[i] as number) +
      (t3 - 2 * t2 + t) * h * (m[i] as number) +
      (-2 * t3 + 3 * t2) * (y[i + 1] as number) +
      (t3 - t2) * h * (m[i + 1] as number);
    return Math.min(1, Math.max(0, v));
  };
}

export const CURVE_SIZE = 1024;

/** RGBA table: per channel its own curve, then the combined one. */
export function curveTable(
  master: CurvePoints,
  red: CurvePoints,
  green: CurvePoints,
  blue: CurvePoints,
): Float32Array {
  const all = curveFunction(master);
  const channels = [red, green, blue].map(curveFunction);
  const data = new Float32Array(CURVE_SIZE * 4);
  for (let i = 0; i < CURVE_SIZE; i++) {
    const v = i / (CURVE_SIZE - 1);
    channels.forEach((f, c) => {
      data[i * 4 + c] = all(f(v));
    });
    data[i * 4 + 3] = 1;
  }
  return data;
}
