/** Rotations as four numbers, and as the degrees around x, y and z that objects have. */
export type V3 = [number, number, number];
export type Quat = [x: number, y: number, z: number, w: number];

const RAD = Math.PI / 180;

export const times = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const back = ([x, y, z, w]: Quat): Quat => [-x, -y, -z, w];

export function turned(q: Quat, [x, y, z]: V3): V3 {
  const [a, b, c] = times(times(q, [x, y, z, 0]), back(q));
  return [a, b, c];
}

/** First around x, then y, then z, as `placeMatrix` of the motion package. */
export function fromDegrees([x, y, z]: V3): Quat {
  const about = (axis: 0 | 1 | 2, degrees: number): Quat => {
    const half = (degrees * RAD) / 2;
    const q: Quat = [0, 0, 0, Math.cos(half)];
    q[axis] = Math.sin(half);
    return q;
  };
  return times(about(2, z), times(about(1, y), about(0, x)));
}

/** Degrees between two rotations. */
export function apart(a: Quat, b: Quat): number {
  const d = times(back(a), b);
  return (2 * Math.atan2(Math.hypot(d[0], d[1], d[2]), Math.abs(d[3]))) / RAD;
}

/** Part of the way from one rotation to the next, the short way round. */
export function between(a: Quat, b: Quat, t: number): Quat {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const sign = dot < 0 ? -1 : 1;
  dot = Math.min(1, Math.abs(dot));
  const angle = Math.acos(dot);
  const s = Math.sin(angle);
  const [p, q] = s < 1e-6 ? [1 - t, t] : [Math.sin((1 - t) * angle) / s, Math.sin(t * angle) / s];
  const out = a.map((v, i) => v * p + b[i]! * q * sign) as Quat;
  const size = Math.hypot(...out);
  return out.map((v) => v / size) as Quat;
}

const near = (v: number, to: number) => v + Math.round((to - v) / 360) * 360;

/** The degrees of a rotation that lie closest to the ones before: they never jump by a turn. */
export function toDegrees(q: Quat, before: V3): V3 {
  const [x, y, z, w] = q;
  const sin = Math.max(-1, Math.min(1, 2 * (w * y - x * z)));
  let one: V3;
  if (Math.abs(sin) > 1 - 1e-12) {
    // Looking straight along: x and z turn the same way, so x can stay.
    const both = 2 * Math.atan2(sin > 0 ? -x : x, w);
    const a = before[0] * RAD;
    one = [a, Math.asin(sin), sin > 0 ? both + a : both - a];
  } else {
    one = [
      Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)),
      Math.asin(sin),
      Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)),
    ];
  }
  const two: V3 = [one[0] + Math.PI, Math.PI - one[1], one[2] + Math.PI];
  const [a, b] = [one, two].map((r) => r.map((v, i) => near(v / RAD, before[i]!)) as V3) as [
    V3,
    V3,
  ];
  const far = (r: V3) => r.reduce((sum, v, i) => sum + Math.abs(v - before[i]!), 0);
  return far(a) <= far(b) ? a : b;
}
