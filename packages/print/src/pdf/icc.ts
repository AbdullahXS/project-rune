/**
 * A printer's ICC profile, version 2 or 4: from colours to inks, and from inks back to what the
 * print looks like. The file is untrusted: every offset is checked.
 */
import { type ToCmyk, toLab } from "./colour.ts";

type Lab = [number, number, number];

export interface IccProfile {
  name: string;
  /** 2 or 4. */
  version: number;
  convert: ToCmyk;
  /** What inks (0 to 1) look like, seen from the white of the paper. Null: the file does not say. */
  look: ((inks: ArrayLike<number>) => Lab) | null;
  /** The light the paper gives back, as XYZ under D50. */
  paper: Lab;
  bytes: Uint8Array;
}

const MAX_PROFILE = 8 * 1024 * 1024;
const D50: Lab = [0.9642, 1, 0.8249];
const clamp = (v: number) => (v > 0 ? (v < 1 ? v : 1) : 0);

type Step = (values: number[]) => number[];
type Curve = (v: number) => number;

/** Between the corners of the cell that the values fall into, for any number of inputs. */
function grid(sizes: readonly number[], outputs: number, read: (index: number) => number): Step {
  const strides = sizes.map((_, i) => sizes.slice(i + 1).reduce((a, b) => a * b, outputs));
  return (values) => {
    const at = values.map((v, i) => clamp(v) * (sizes[i]! - 1));
    const low = at.map((v, i) => Math.min(Math.max(0, sizes[i]! - 2), Math.floor(v)));
    const out = new Array<number>(outputs).fill(0);
    for (let corner = 0; corner < 1 << sizes.length; corner++) {
      let weight = 1;
      let index = 0;
      for (let i = 0; i < sizes.length; i++) {
        const up = (corner >> i) & 1;
        const part = at[i]! - low[i]!;
        weight *= up ? part : 1 - part;
        index += (low[i]! + up) * strides[i]!;
      }
      if (weight) for (let o = 0; o < outputs; o++) out[o]! += weight * read(index + o);
    }
    return out;
  };
}

/** Reads one of the tables. `inputs` and `outputs` are what it has to have. */
function tableOf(
  bytes: Uint8Array,
  view: DataView,
  tag: { at: number; size: number },
  inputs: number,
  outputs: number,
  bad: (why: string) => Error,
): { step: Step; legacy: boolean } {
  const type = String.fromCharCode(...bytes.subarray(tag.at, tag.at + 4));
  const end = tag.at + tag.size;
  const room = (at: number, size: number) => {
    if (at < tag.at || at + size > end) throw bad("its table is cut off");
  };
  room(tag.at, 32);
  if (bytes[tag.at + 8] !== inputs || bytes[tag.at + 9] !== outputs) {
    throw bad("its table has the wrong shape");
  }
  const samples = (at: number, wide: boolean) =>
    wide ? (i: number) => view.getUint16(at + i * 2) / 65535 : (i: number) => bytes[at + i]! / 255;
  const listed = (at: number, count: number, wide: boolean): Curve => {
    const read = samples(at, wide);
    return (v) => {
      const p = clamp(v) * (count - 1);
      const i = Math.min(count - 2, Math.floor(p));
      return read(i) + (read(i + 1) - read(i)) * (p - i);
    };
  };

  if (type === "mft1" || type === "mft2") {
    const wide = type === "mft2";
    const step = wide ? 2 : 1;
    const points = bytes[tag.at + 10]!;
    if (points < 2) throw bad("its table has the wrong shape");
    if (wide) room(tag.at, 52);
    const before = wide ? view.getUint16(tag.at + 48) : 256;
    const after = wide ? view.getUint16(tag.at + 50) : 256;
    if (before < 2 || after < 2 || before > 4096 || after > 4096) {
      throw bad("its curves have the wrong length");
    }
    const inAt = tag.at + (wide ? 52 : 48);
    const gridAt = inAt + inputs * before * step;
    const outAt = gridAt + points ** inputs * outputs * step;
    room(outAt, outputs * after * step);
    const start = Array.from({ length: inputs }, (_, i) =>
      listed(inAt + i * before * step, before, wide),
    );
    const finish = Array.from({ length: outputs }, (_, i) =>
      listed(outAt + i * after * step, after, wide),
    );
    const cells = grid(new Array(inputs).fill(points), outputs, samples(gridAt, wide));
    return {
      step: (v) => cells(v.map((x, i) => start[i]!(x))).map((x, i) => finish[i]!(x)),
      legacy: wide,
    };
  }

  if (type !== "mAB " && type !== "mBA ") throw bad("its tables are of an unknown kind");
  const part = (field: number) => {
    const at = view.getUint32(tag.at + field);
    return at === 0 ? 0 : tag.at + at;
  };
  const curves = (from: number, count: number): Step => {
    let at = from;
    const list: Curve[] = [];
    for (let i = 0; i < count; i++) {
      room(at, 12);
      const kind = String.fromCharCode(...bytes.subarray(at, at + 4));
      let size: number;
      if (kind === "curv") {
        const entries = view.getUint32(at + 8);
        if (entries > 65536) throw bad("its curves have the wrong length");
        size = 12 + entries * 2;
        room(at, size);
        if (entries === 0) list.push((v) => v);
        else if (entries === 1) {
          const gamma = view.getUint16(at + 12) / 256;
          list.push((v) => clamp(v) ** gamma);
        } else list.push(listed(at + 12, entries, true));
      } else if (kind === "para") {
        const shape = view.getUint16(at + 8);
        const count = [1, 3, 4, 5, 7][shape];
        if (!count) throw bad("its curves are of an unknown kind");
        size = 12 + count * 4;
        room(at, size);
        const [g = 1, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = Array.from(
          { length: count },
          (_, k) => view.getInt32(at + 12 + k * 4) / 65536,
        );
        const power = (v: number) => Math.max(0, a * v + b) ** g;
        const shapes: Curve[] = [
          (v) => Math.max(0, v) ** g,
          (v) => (a * v + b >= 0 ? power(v) : 0),
          (v) => (a * v + b >= 0 ? power(v) + c : c),
          (v) => (v >= d ? power(v) : c * v),
          (v) => (v >= d ? power(v) + e : c * v + f),
        ];
        const shaped = shapes[shape]!;
        list.push((v) => clamp(shaped(clamp(v))));
      } else throw bad("its curves are of an unknown kind");
      at += Math.ceil(size / 4) * 4;
    }
    return (v) => v.map((x, i) => list[i]!(x));
  };
  const matrix = (at: number): Step => {
    room(at, 48);
    const m = Array.from({ length: 12 }, (_, i) => view.getInt32(at + i * 4) / 65536);
    return ([x = 0, y = 0, z = 0]) =>
      [0, 1, 2].map((r) =>
        clamp(m[r * 3]! * x + m[r * 3 + 1]! * y + m[r * 3 + 2]! * z + m[9 + r]!),
      );
  };
  const cells = (at: number): Step => {
    room(at, 20);
    const sizes = [...bytes.subarray(at, at + inputs)];
    const width = bytes[at + 16];
    if (sizes.some((s) => s < 1) || (width !== 1 && width !== 2)) {
      throw bad("its table has the wrong shape");
    }
    room(at + 20, sizes.reduce((a, b) => a * b, 1) * outputs * width);
    return grid(sizes, outputs, samples(at + 20, width === 2));
  };
  const [b, m, mid, c, a] = [12, 16, 20, 24, 28].map(part) as [
    number,
    number,
    number,
    number,
    number,
  ];
  if (!c) throw bad("its table has the wrong shape");
  const forward = type === "mAB ";
  // Lab is on the side of the B curves, the inks on that of the A curves.
  const steps: Step[] = [];
  if (a) steps.push(curves(a, forward ? inputs : outputs));
  steps.push(cells(c));
  const near = forward ? outputs : inputs;
  if (mid) steps.push(curves(mid, near));
  if (m) steps.push(matrix(m));
  if (b) steps.push(curves(b, near));
  if (!forward) steps.reverse();
  return { step: (v) => steps.reduce((x, step) => step(x), v), legacy: false };
}

/** The numbers of Lab as tables hold them. The 16 bits of version 2 leave a little room above. */
const encode = ([L, a, b]: Lab, legacy: boolean): number[] =>
  legacy
    ? [(L * 652.8) / 65535, ((a + 128) * 256) / 65535, ((b + 128) * 256) / 65535]
    : [L / 100, (a + 128) / 255, (b + 128) / 255];
const decode = ([L = 0, a = 0, b = 0]: number[], legacy: boolean): Lab =>
  legacy
    ? [(L * 65535) / 652.8, (a * 65535) / 256 - 128, (b * 65535) / 256 - 128]
    : [L * 100, a * 255 - 128, b * 255 - 128];

export function parseIcc(bytes: Uint8Array): IccProfile {
  const bad = (why: string) => new Error(`This ICC profile cannot be used: ${why}.`);
  if (bytes.length < 132 || bytes.length > MAX_PROFILE) throw bad("its size is wrong");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sign = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (sign(36) !== "acsp") throw bad("it is not an ICC profile");
  if (sign(16) !== "CMYK") throw bad("it is not for CMYK");
  if (sign(20) !== "Lab ") throw bad("it does not work through Lab");
  const tags = new Map<string, { at: number; size: number }>();
  const count = view.getUint32(128);
  if (count > 1000 || 132 + count * 12 > bytes.length) throw bad("its table of contents is broken");
  for (let i = 0; i < count; i++) {
    const entry = 132 + i * 12;
    const at = view.getUint32(entry + 4);
    const size = view.getUint32(entry + 8);
    if (at + size > bytes.length || size < 8) throw bad("an entry points outside the file");
    tags.set(sign(entry), { at, size });
  }
  // Relative colorimetric first, then perceptual.
  const into = tags.get("B2A1") ?? tags.get("B2A0");
  if (!into) throw bad("it has no table from colour to ink");
  const inks = tableOf(bytes, view, into, 3, 4, bad);
  const back = tags.get("A2B1") ?? tags.get("A2B0");
  const seen = back ? tableOf(bytes, view, back, 4, 3, bad) : null;

  let paper = D50;
  const white = tags.get("wtpt");
  if (white && white.size >= 20 && sign(white.at) === "XYZ ") {
    const xyz = [8, 12, 16].map((o) => view.getInt32(white.at + o) / 65536) as Lab;
    if (xyz.every((v) => v > 0.2 && v < 1.5)) paper = xyz;
  }
  return {
    name: nameOf(bytes, view, tags.get("desc")) || "CMYK profile",
    version: bytes[8]!,
    convert: (r, g, b, out) => {
      out.set(inks.step(encode(toLab(r, g, b), inks.legacy)).map(clamp));
    },
    look: seen && ((four) => decode(seen.step(Array.from(four)), seen.legacy)),
    paper,
    bytes,
  };
}

/** The name of the profile: plain letters in version 2, one for each language in version 4. */
function nameOf(
  bytes: Uint8Array,
  view: DataView,
  tag: { at: number; size: number } | undefined,
): string {
  if (!tag || tag.size < 12) return "";
  const kind = String.fromCharCode(...bytes.subarray(tag.at, tag.at + 4));
  let text = "";
  if (kind === "desc") {
    const length = Math.min(view.getUint32(tag.at + 8), tag.size - 12, 100);
    text = String.fromCharCode(...bytes.subarray(tag.at + 12, tag.at + 12 + length));
  } else if (kind === "mluc" && tag.size >= 28 && view.getUint32(tag.at + 8) > 0) {
    const length = Math.min(view.getUint32(tag.at + 20), 200);
    const from = view.getUint32(tag.at + 24);
    if (from + length <= tag.size) {
      text = new TextDecoder("utf-16be").decode(
        bytes.subarray(tag.at + from, tag.at + from + length),
      );
    }
  }
  return text.replace(/\0.*$/s, "").trim();
}
