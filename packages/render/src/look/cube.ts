/** .cube colour looks: reading them and working out a colour, without a graphics chip. */

export const MAX_CUBE = 65;
const MAX_CURVE = 65536;
/** Curves are kept at this many steps: a texture row every chip can hold. */
const CURVE = 4096;

export class LookError extends Error {
  override name = "LookError";
}

type Rgb = [number, number, number];

export interface Lut {
  /** Values per side; 0 when the file has curves only. Red changes fastest, three numbers each. */
  size: number;
  cube: Float32Array;
  /** One curve per channel, applied first; empty when there is none. */
  curve: Float32Array;
  /** Input colours at the first and last value of the cube, and of the curve. */
  range: { min: Rgb; max: Rgb };
  curveRange: { min: Rgb; max: Rgb };
}

/** Longer lines are nobody's look. */
const MAX_LINE = 512;

/** Reads a .cube file as Adobe and Resolve write them. The file is hostile until it is read. */
export function readCube(text: string): Lut {
  let size = 0;
  let steps = 0;
  const range = { min: [0, 0, 0] as Rgb, max: [1, 1, 1] as Rgb };
  const curveRange = { min: [0, 0, 0] as Rgb, max: [1, 1, 1] as Rgb };
  let values: Float32Array | null = null;
  let filled = 0;
  const three = (words: string[]): Rgb => {
    const out = words.slice(0, 3).map(Number) as Rgb;
    if (words.length !== 3 || !out.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e5)) {
      throw new LookError("The look is damaged");
    }
    return out;
  };
  const count = (word: string | undefined, max: number, over: string) => {
    const n = Number(word);
    if (!Number.isInteger(n) || n < 2) throw new LookError("The look is damaged");
    if (n > max) throw new LookError(over);
    return n;
  };
  let at = 0;
  while (at < text.length) {
    let end = text.indexOf("\n", at);
    if (end < 0) end = text.length;
    if (end - at > MAX_LINE) throw new LookError("This is not a .cube look");
    const line = text.slice(at, end).trim();
    at = end + 1;
    if (!line || line.startsWith("#")) continue;
    const words = line.split(/\s+/);
    const [head = ""] = words;
    if (/^[-+.\d]/.test(head)) {
      const total = steps + size ** 3;
      if (!total) throw new LookError("This is not a .cube look");
      values ??= new Float32Array(total * 3);
      if (filled >= values.length) throw new LookError("The look has more colours than it says");
      values.set(three(words), filled);
      filled += 3;
      continue;
    }
    if (values) throw new LookError("The look is damaged");
    const rest = words.slice(1);
    if (head === "LUT_3D_SIZE") {
      size = count(rest[0], MAX_CUBE, `Looks up to ${MAX_CUBE} steps a side can be opened`);
    } else if (head === "LUT_1D_SIZE") {
      steps = count(rest[0], MAX_CURVE, "The look's curves are too long");
    } else if (head === "DOMAIN_MIN") {
      range.min = three(rest);
      curveRange.min = [...range.min];
    } else if (head === "DOMAIN_MAX") {
      range.max = three(rest);
      curveRange.max = [...range.max];
    } else if (head === "LUT_3D_INPUT_RANGE" || head === "LUT_1D_INPUT_RANGE") {
      const [lo = "", hi = ""] = rest;
      const to = head === "LUT_3D_INPUT_RANGE" ? range : curveRange;
      to.min = three([lo, lo, lo]);
      to.max = three([hi, hi, hi]);
    }
    // TITLE and words of other programs change nothing.
  }
  if (!values || filled !== values.length) throw new LookError("The look is not complete");
  for (const r of [range, curveRange]) {
    if (r.min.some((v, i) => (r.max[i] as number) - v < 1e-6)) {
      throw new LookError("The look is damaged");
    }
  }
  return {
    size,
    cube: values.subarray(steps * 3),
    curve: shorten(values.subarray(0, steps * 3)),
    range,
    curveRange,
  };
}

function shorten(curve: Float32Array): Float32Array {
  const steps = curve.length / 3;
  if (steps <= CURVE) return curve;
  const out = new Float32Array(CURVE * 3);
  for (let i = 0; i < CURVE; i++) {
    const x = (i / (CURVE - 1)) * (steps - 1);
    const k = Math.min(steps - 2, Math.floor(x));
    for (let c = 0; c < 3; c++) {
      const a = curve[k * 3 + c] as number;
      out[i * 3 + c] = a + ((curve[k * 3 + 3 + c] as number) - a) * (x - k);
    }
  }
  return out;
}

const share = (v: number, lo: number, hi: number) => Math.min(1, Math.max(0, (v - lo) / (hi - lo)));

/**
 * One colour through the look. Between the values of the cube the four corners of the tetrahedron
 * the colour lies in are mixed. Unlike the usual mix of all eight corners this never brings colour
 * into greys, and it takes half the reads. The shader in `effects/look.ts` does the same.
 */
export function lookAt(lut: Lut, colour: Rgb): Rgb {
  let c = colour;
  const steps = lut.curve.length / 3;
  if (steps) {
    c = c.map((v, i) => {
      const x =
        share(v, lut.curveRange.min[i] as number, lut.curveRange.max[i] as number) * (steps - 1);
      const k = Math.min(steps - 2, Math.floor(x));
      const a = lut.curve[k * 3 + i] as number;
      return a + ((lut.curve[k * 3 + 3 + i] as number) - a) * (x - k);
    }) as Rgb;
  }
  const { size, cube } = lut;
  if (!size) return c;
  const base = [0, 0, 0];
  const f = c.map((v, i) => {
    const x = share(v, lut.range.min[i] as number, lut.range.max[i] as number) * (size - 1);
    base[i] = Math.min(size - 2, Math.floor(x));
    return x - (base[i] as number);
  });
  const stride = [3, size * 3, size * size * 3];
  // From the near corner to the far one, along the largest remainder first.
  const order = [0, 1, 2].sort((a, b) => (f[b] as number) - (f[a] as number) || a - b);
  let at = base.reduce((sum, b, i) => sum + b * (stride[i] as number), 0);
  let left = 1;
  const out: Rgb = [0, 0, 0];
  for (let k = 0; k <= 3; k++) {
    const axis = order[k];
    const next = axis === undefined ? 0 : (f[axis] as number);
    for (let i = 0; i < 3; i++)
      out[i] = (out[i] as number) + (left - next) * (cube[at + i] as number);
    left = next;
    if (axis !== undefined) at += stride[axis] as number;
  }
  return out;
}
