/**
 * Colour profiles inside files: enough of ICC to bring pixels of common RGB spaces (Adobe RGB,
 * Display P3, ProPhoto) into one of the two spaces that a page can show.
 */
export type Space = "srgb" | "display-p3";

export interface Profile {
  name: string;
  /** Linear light to XYZ under D50, by rows. */
  matrix: readonly number[];
  /** Each value of a channel as linear light. */
  curves: readonly [Float32Array, Float32Array, Float32Array];
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const display = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const times = (a: readonly number[], b: readonly number[]): number[] =>
  Array.from({ length: 9 }, (_, i) => {
    const row = Math.floor(i / 3) * 3;
    const n = (m: readonly number[], at: number) => m[at] as number;
    return (
      n(a, row) * n(b, i % 3) +
      n(a, row + 1) * n(b, (i % 3) + 3) +
      n(a, row + 2) * n(b, (i % 3) + 6)
    );
  });
const SRGB_TO_P3 = [
  0.8224621, 0.177538, 0, 0.0331941, 0.9668058, 0, 0.0170827, 0.0723974, 0.9105199,
];
const P3_TO_SRGB = [
  1.2249401, -0.2249404, 0, -0.0420569, 1.0420571, 0, -0.0196376, -0.0786361, 1.0982735,
];
/** XYZ under D50 to linear light. */
const XYZ_TO_SRGB = [
  3.1338561, -1.6168667, -0.4906146, -0.9787684, 1.9161415, 0.033454, 0.0719453, -0.2289914,
  1.4052427,
];
const XYZ_TO: Record<Space, number[]> = {
  srgb: XYZ_TO_SRGB,
  "display-p3": times(SRGB_TO_P3, XYZ_TO_SRGB),
};

/** Null for anything but a plain RGB profile: tables, other colour models, broken ones. */
export function readProfile(b: Uint8Array): Profile | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const word = (at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  try {
    if (word(36) !== "acsp" || word(16) !== "RGB " || word(20) !== "XYZ ") return null;
    const tags = new Map<string, number>();
    const count = Math.min(100, v.getUint32(128));
    for (let i = 0; i < count; i++) tags.set(word(132 + i * 12), v.getUint32(136 + i * 12));
    const column = (tag: string) => {
      const at = tags.get(tag);
      if (at === undefined || word(at) !== "XYZ ") throw new Error("No matrix");
      return [8, 12, 16].map((o) => v.getInt32(at + o) / 65536);
    };
    const curve = (tag: string): Float32Array => {
      const at = tags.get(tag);
      if (at === undefined) throw new Error("No curve");
      const f = (o: number) => v.getInt32(at + o) / 65536;
      let of: (x: number) => number;
      if (word(at) === "curv") {
        const n = v.getUint32(at + 8);
        if (n === 0) of = (x) => x;
        else if (n === 1) {
          const gamma = v.getUint16(at + 12) / 256;
          of = (x) => x ** gamma;
        } else {
          if (n > 65536) throw new Error("Too long");
          of = (x) => {
            const p = x * (n - 1);
            const i = Math.min(n - 2, Math.floor(p));
            const [lo, hi] = [v.getUint16(at + 12 + i * 2), v.getUint16(at + 14 + i * 2)];
            return (lo + (hi - lo) * (p - i)) / 65535;
          };
        }
      } else if (word(at) === "para") {
        const kind = v.getUint16(at + 8);
        const g = f(12);
        if (kind === 0) of = (x) => x ** g;
        else if (kind === 3) {
          const [a, c0, c1, d] = [f(16), f(20), f(24), f(28)];
          of = (x) => (x >= d ? (a * x + c0) ** g : c1 * x);
        } else if (kind === 4) {
          const [a, c0, c1, d, e, o] = [f(16), f(20), f(24), f(28), f(32), f(36)];
          of = (x) => (x >= d ? (a * x + c0) ** g + e : c1 * x + o);
        } else return bad();
      } else return bad();
      const out = Float32Array.from({ length: 256 }, (_, i) => of(i / 255));
      return out.every(Number.isFinite) ? out : bad();
    };
    const bad = (): never => {
      throw new Error("Not understood");
    };
    const [r, g, bl] = [column("rXYZ"), column("gXYZ"), column("bXYZ")];
    const matrix = [0, 1, 2].flatMap((i) => [r[i] as number, g[i] as number, bl[i] as number]);
    // The name stands behind a length, with one byte a letter in old files and two in new ones.
    const at = tags.get("desc");
    let name = "";
    if (at !== undefined) {
      if (word(at) === "desc")
        name = String.fromCharCode(
          ...b.subarray(at + 12, at + 12 + Math.min(80, v.getUint32(at + 8))),
        );
      else if (word(at) === "mluc") {
        const [length, from] = [Math.min(160, v.getUint32(at + 20)), v.getUint32(at + 24)];
        for (let i = 0; i < length; i += 2) name += String.fromCharCode(v.getUint16(at + from + i));
      }
    }
    return {
      name: name.replace(/[^\x20-\x7e\u00a0-\uffff]/g, "").trim() || "another colour profile",
      matrix,
      curves: [curve("rTRC"), curve("gTRC"), curve("bTRC")],
    };
  } catch {
    return null;
  }
}

/** Changes red, green and blue of a row of RGBA pixels. */
export type Convert = (px: Uint8ClampedArray) => void;

const STEPS = 4096;
const shown = Uint8ClampedArray.from({ length: STEPS + 1 }, (_, i) => display(i / STEPS) * 255);

function through(m: readonly number[], curves: Profile["curves"]): Convert {
  const [a, b, c, d, e, f, g, h, i] = m as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const [R, G, B] = curves;
  const to = (v: number) => shown[v <= 0 ? 0 : v >= 1 ? STEPS : (v * STEPS + 0.5) | 0] as number;
  return (px) => {
    for (let o = 0; o < px.length; o += 4) {
      if (!px[o + 3]) continue;
      const x = R[px[o] as number] as number;
      const y = G[px[o + 1] as number] as number;
      const z = B[px[o + 2] as number] as number;
      px[o] = to(a * x + b * y + c * z);
      px[o + 1] = to(d * x + e * y + f * z);
      px[o + 2] = to(g * x + h * y + i * z);
    }
  };
}
/** The same for 16 bits a channel. */
export type ConvertFine = (px: Uint16Array) => void;
const FINE = 65536;
let shownFine: Float32Array | null = null;
function throughFine(m: readonly number[], curves: Profile["curves"]): ConvertFine {
  shownFine ??= Float32Array.from({ length: FINE + 2 }, (_, i) => display(i / FINE) * 65535);
  const table = shownFine;
  // Between two of the 256 known values of a curve, straight: closer than a step of 16 bits.
  const light = (curve: Float32Array, v: number) => {
    const p = v / 257;
    const i = Math.min(254, p | 0);
    const lo = curve[i] as number;
    return lo + ((curve[i + 1] as number) - lo) * (p - i);
  };
  const to = (v: number) => {
    if (v <= 0) return 0;
    if (v >= 1) return 65535;
    const p = v * FINE;
    const i = p | 0;
    const lo = table[i] as number;
    return lo + ((table[i + 1] as number) - lo) * (p - i) + 0.5;
  };
  const [R, G, B] = curves;
  const n = (i: number) => m[i] as number;
  const [a, b, c, d, e, f, g, h, i] = [n(0), n(1), n(2), n(3), n(4), n(5), n(6), n(7), n(8)];
  return (px) => {
    for (let o = 0; o < px.length; o += 4) {
      const x = light(R, px[o] as number);
      const y = light(G, px[o + 1] as number);
      const z = light(B, px[o + 2] as number);
      px[o] = to(a * x + b * y + c * z);
      px[o + 1] = to(d * x + e * y + f * z);
      px[o + 2] = to(g * x + h * y + i * z);
    }
  };
}
const PLAIN = Float32Array.from({ length: 256 }, (_, i) => linear(i / 255));

/** From one of the two spaces to the other. */
export const between = (from: Space, to: Space): Convert | null =>
  from === to ? null : through(from === "srgb" ? SRGB_TO_P3 : P3_TO_SRGB, [PLAIN, PLAIN, PLAIN]);

export const betweenFine = (from: Space, to: Space): ConvertFine | null =>
  from === to
    ? null
    : throughFine(from === "srgb" ? SRGB_TO_P3 : P3_TO_SRGB, [PLAIN, PLAIN, PLAIN]);
export const converterFine = (profile: Profile, to: Space): ConvertFine | null =>
  converter(profile, to) && throughFine(times(XYZ_TO[to], profile.matrix), profile.curves);

/** Null when the profile already means the same colours. */
export function converter(profile: Profile, to: Space): Convert | null {
  const made = through(times(XYZ_TO[to], profile.matrix), profile.curves);
  const probe = Uint8ClampedArray.from(
    [0, 64, 128, 192, 255].flatMap((r) =>
      [0, 128, 255].flatMap((g) => [0, 128, 255].flatMap((b) => [r, g, b, 255])),
    ),
  );
  const before = probe.slice();
  made(probe);
  return probe.every((v, i) => Math.abs(v - (before[i] as number)) <= 2) ? null : made;
}

/** Whether a page should show it in Display P3 so that no colour is lost that could be kept. */
export function isWide(profile: Profile): boolean {
  // Pure red, green and blue of the profile: does one of them lie outside sRGB?
  return times(XYZ_TO.srgb, profile.matrix).some((v) => v < -0.02);
}
