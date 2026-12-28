/** Small steps shared by the drawn parts. */
const round = (v: number) => Math.round(v * 100) / 100;

/** A path of M, L, C, Q and Z only, turned round its origin, resized and moved to a point. */
export function placed(d: string, x: number, y: number, degrees = 0, scale = 1): string {
  const a = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a) * scale, Math.sin(a) * scale];
  return d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, px, py) => {
    const [u, v] = [Number(px), Number(py)];
    return `${round(x + u * cos - v * sin)} ${round(y + u * sin + v * cos)}`;
  });
}

/** A pointed leaf, 40 high, standing on its stalk at the origin. */
export const LEAF = "M0 0Q18 -18 0 -40Q-18 -18 0 0Z";

/** A star with four points, 40 across. */
export const SPARK = "M0 -20Q3 -3 20 0Q3 3 0 20Q-3 3 -20 0Q-3 -3 0 -20Z";
