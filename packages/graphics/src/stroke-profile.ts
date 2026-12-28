/** Widths along a line: the points a person sets, and the smooth change between them. */
import type { StrokeProfile, VectorNode, WidthPoint } from "@rune/document";

export type WidthSide = "left" | "right";
export interface Reach {
  /** Share of half the line's width. */
  w: number;
  /** Change of `w` over the whole length. */
  slope: number;
}

export const EVEN: StrokeProfile = [
  { at: 0, left: 1, right: 1 },
  { at: 1, left: 1, right: 1 },
];

const even = (points: readonly (readonly [number, number])[]): StrokeProfile =>
  points.map(([at, w]) => ({ at, left: w, right: w }));

/** Ready-made widths, the plain line first. */
export const PROFILES: { id: string; label: string; profile: StrokeProfile | null }[] = [
  { id: "even", label: "Even", profile: null },
  {
    id: "lens",
    label: "Thin ends",
    profile: even([
      [0, 0],
      [0.5, 1],
      [1, 0],
    ]),
  },
  {
    id: "end",
    label: "Thin end",
    profile: even([
      [0, 1],
      [0.5, 0.72],
      [1, 0],
    ]),
  },
  {
    id: "start",
    label: "Thin start",
    profile: even([
      [0, 0],
      [0.5, 0.72],
      [1, 1],
    ]),
  },
  {
    id: "waist",
    label: "Thin middle",
    profile: even([
      [0, 1],
      [0.5, 0.2],
      [1, 1],
    ]),
  },
  {
    id: "swell",
    label: "Swell",
    profile: even([
      [0, 0.15],
      [0.25, 1],
      [0.55, 0.3],
      [0.8, 0.75],
      [1, 0],
    ]),
  },
  {
    id: "leaf",
    label: "One side",
    profile: [
      { at: 0, left: 0.05, right: 0.05 },
      { at: 0.4, left: 1.9, right: 0.05 },
      { at: 1, left: 0, right: 0 },
    ],
  },
];

export const sortedProfile = (profile: StrokeProfile): StrokeProfile =>
  [...profile].sort((a, b) => a.at - b.at);

/** The widths a line has now, also when they come from the simpler taper or are even. */
export function profileOf(node: VectorNode): StrokeProfile {
  if (node.strokeProfile) return sortedProfile(node.strokeProfile);
  const taper = node.strokeTaper;
  if (!taper) return EVEN;
  const half = (end: number) => end + (1 - end) * Math.SQRT1_2;
  return even([
    [0, taper.start],
    [0.25, half(taper.start)],
    [0.5, 1],
    [0.75, half(taper.end)],
    [1, taper.end],
  ]);
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;
export const sameProfile = (a: StrokeProfile, b: StrokeProfile): boolean =>
  a.length === b.length &&
  a.every((p, i) => {
    const q = b[i] as WidthPoint;
    return same(p.at, q.at) && same(p.left, q.left) && same(p.right, q.right);
  });

/** The wider side at the widest place, as a share of half the line's width. */
export const widestOf = (node: VectorNode): number =>
  node.strokeProfile ? Math.max(...node.strokeProfile.map((p) => Math.max(p.left, p.right))) : 1;

/**
 * Width at any place, without overshooting the points: monotone cubic curves between them
 * (Fritsch and Butland), level before the first and after the last.
 */
export function reachAlong(profile: StrokeProfile, side: WidthSide): (at: number) => Reach {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of sortedProfile(profile)) {
    // Two points at one place: the later one counts.
    if (xs.length > 0 && p.at - (xs.at(-1) as number) < 1e-6) ys[ys.length - 1] = p[side];
    else {
      xs.push(p.at);
      ys.push(p[side]);
    }
  }
  const n = xs.length;
  const x = (i: number) => xs[i] as number;
  const y = (i: number) => ys[i] as number;
  if (n < 2) return () => ({ w: ys[0] ?? 1, slope: 0 });
  const h = (i: number) => x(i + 1) - x(i);
  const d = (i: number) => (y(i + 1) - y(i)) / h(i);
  const tip = (h0: number, h1: number, d0: number, d1: number) => {
    const m = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
    if (m * d0 <= 0) return 0;
    return d0 * d1 <= 0 && Math.abs(m) > 3 * Math.abs(d0) ? 3 * d0 : m;
  };
  const slopes = xs.map((_, i) => {
    if (n === 2) return d(0);
    if (i === 0) return tip(h(0), h(1), d(0), d(1));
    if (i === n - 1) return tip(h(n - 2), h(n - 3), d(n - 2), d(n - 3));
    const [a, b] = [d(i - 1), d(i)];
    if (a * b <= 0) return 0;
    const w1 = 2 * h(i) + h(i - 1);
    const w2 = h(i) + 2 * h(i - 1);
    return (w1 + w2) / (w1 / a + w2 / b);
  });
  return (at) => {
    if (at <= x(0)) return { w: y(0), slope: at < x(0) - 1e-9 ? 0 : (slopes[0] as number) };
    if (at >= x(n - 1)) {
      return { w: y(n - 1), slope: at > x(n - 1) + 1e-9 ? 0 : (slopes[n - 1] as number) };
    }
    let i = 0;
    while (i < n - 2 && at > x(i + 1)) i++;
    const size = h(i);
    const t = (at - x(i)) / size;
    const [m0, m1] = [(slopes[i] as number) * size, (slopes[i + 1] as number) * size];
    const [y0, y1] = [y(i), y(i + 1)];
    const w =
      (2 * t ** 3 - 3 * t ** 2 + 1) * y0 +
      (t ** 3 - 2 * t ** 2 + t) * m0 +
      (3 * t ** 2 - 2 * t ** 3) * y1 +
      (t ** 3 - t ** 2) * m1;
    const slope =
      ((6 * t ** 2 - 6 * t) * y0 +
        (3 * t ** 2 - 4 * t + 1) * m0 +
        (6 * t - 6 * t ** 2) * y1 +
        (3 * t ** 2 - 2 * t) * m1) /
      size;
    return { w: Math.max(0, w), slope };
  };
}

/** Left and right widths at one place. */
export const widthAt = (profile: StrokeProfile, at: number): WidthPoint => ({
  at,
  left: reachAlong(profile, "left")(at).w,
  right: reachAlong(profile, "right")(at).w,
});

/** The widths of a line that is walked the other way. */
export const reverseProfile = (profile: StrokeProfile): StrokeProfile =>
  sortedProfile(profile)
    .reverse()
    .map((p) => ({ at: 1 - p.at, left: p.right, right: p.left }));

export const swapSides = (profile: StrokeProfile): StrokeProfile =>
  profile.map((p) => ({ at: p.at, left: p.right, right: p.left }));

/** The widths of the part between two places, spread over a line of its own. */
export function cutProfile(profile: StrokeProfile, from: number, to: number): StrokeProfile {
  const size = to - from;
  if (size <= 1e-9) return [{ ...widthAt(profile, from), at: 0 }];
  const inside = sortedProfile(profile).filter((p) => p.at > from + 1e-6 && p.at < to - 1e-6);
  return [
    { ...widthAt(profile, from), at: 0 },
    ...inside.map((p) => ({ ...p, at: (p.at - from) / size })),
    { ...widthAt(profile, to), at: 1 },
  ];
}

/** The widths of a closed outline that now begins at the place `from`. */
export function turnProfile(profile: StrokeProfile, from: number): StrokeProfile {
  if (from <= 1e-6 || from >= 1 - 1e-6) return profile;
  const seam = 1 - from;
  const [first, second] = [cutProfile(profile, from, 1), cutProfile(profile, 0, from)];
  return [
    ...first.map((p) => ({ ...p, at: p.at * seam })),
    // A hair later, so that a jump in width at the old beginning stays one.
    ...second.map((p) => ({ ...p, at: Math.min(1, seam + 1e-4 + p.at * (from - 1e-4)) })),
  ].slice(0, 64);
}
