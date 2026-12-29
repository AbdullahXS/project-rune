/** A knot of four loops in one line, on a field of 240: the logo and its film draw the same one. */
type P = readonly [x: number, y: number];

export const KNOT: readonly P[] = [
  [120, 40],
  [168, 12],
  [212, 44],
  [200, 96],
  [150, 118],
  [90, 122],
  [40, 144],
  [28, 196],
  [72, 228],
  [120, 200],
  [140, 150],
  [140, 90],
  [120, 40],
  [72, 12],
  [28, 44],
  [40, 96],
  [90, 118],
  [150, 122],
  [200, 144],
  [212, 196],
  [168, 228],
  [120, 200],
  [100, 150],
  [100, 90],
  [120, 40],
];

const f = (v: number) => Math.round(v * 10) / 10;

/** The line from one point to a later one, as smooth as in the film. */
export function knotPath(from = 0, to = KNOT.length - 1): string {
  const last = KNOT.length - 1;
  // The end meets the beginning, so the neighbours are taken from the round.
  const at = (i: number) => KNOT[(i + last) % last] as P;
  let d = `M${at(from).join(" ")}`;
  for (let i = from; i < to; i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${c.join(" ")}`;
  }
  return d;
}
