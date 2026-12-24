/**
 * sRGB to four inks. Without a profile the conversion is the plain, documented one: black takes
 * the part the three colours share (K = 1 − max(R, G, B)) and the others are what is left of it,
 * so black is pure black and greys use black ink only. With an ICC output profile its own tables
 * are used. Both are then held to the ink limit by reducing cyan, magenta and yellow.
 */

/** Writes four values from 0 to 1. Input is 0 to 255. */
export type ToCmyk = (r: number, g: number, b: number, out: Float64Array) => void;

export function limitInk(out: Float64Array, limit: number): void {
  const [c, m, y, k] = out as unknown as [number, number, number, number];
  const colours = c + m + y;
  if (colours + k <= limit || colours === 0) return;
  const scale = Math.max(0, limit - k) / colours;
  out[0] = c * scale;
  out[1] = m * scale;
  out[2] = y * scale;
}

export const deviceCmyk: ToCmyk = (r, g, b, out) => {
  const k = 1 - Math.max(r, g, b) / 255;
  const rest = 1 - k;
  out[0] = rest > 0 ? (1 - r / 255 - k) / rest : 0;
  out[1] = rest > 0 ? (1 - g / 255 - k) / rest : 0;
  out[2] = rest > 0 ? (1 - b / 255 - k) / rest : 0;
  out[3] = k;
};

export const withInkLimit =
  (convert: ToCmyk, percent: number): ToCmyk =>
  (r, g, b, out) => {
    convert(r, g, b, out);
    limitInk(out, percent / 100);
  };

const MAX_PROFILE = 8 * 1024 * 1024;

export interface IccProfile {
  name: string;
  convert: ToCmyk;
  bytes: Uint8Array;
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** sRGB to CIE Lab under D50, the meeting place of profiles (Bradford-adapted matrix). */
export function toLab(r: number, g: number, b: number): [number, number, number] {
  const R = linear(r / 255);
  const G = linear(g / 255);
  const B = linear(b / 255);
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116);
  const fx = f((0.4360747 * R + 0.3850649 * G + 0.1430804 * B) / 0.9642);
  const fy = f(0.2225045 * R + 0.7168786 * G + 0.0606169 * B);
  const fz = f((0.0139322 * R + 0.0971045 * G + 0.7141733 * B) / 0.8249);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** Reads a printer's ICC profile. The file is untrusted: every offset is checked. */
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
  const tag = tags.get("B2A1") ?? tags.get("B2A0");
  if (!tag) throw bad("it has no table from colour to ink");
  const type = sign(tag.at);
  if (type !== "mft1" && type !== "mft2") {
    throw bad("only version 2 tables (mft1, mft2) are read");
  }
  const wide = type === "mft2";
  const [inputs, outputs, grid] = [bytes[tag.at + 8]!, bytes[tag.at + 9]!, bytes[tag.at + 10]!];
  if (inputs !== 3 || outputs !== 4 || grid < 2) throw bad("its table has the wrong shape");
  const inEntries = wide ? view.getUint16(tag.at + 48) : 256;
  const outEntries = wide ? view.getUint16(tag.at + 50) : 256;
  if (inEntries < 2 || outEntries < 2 || inEntries > 4096 || outEntries > 4096) {
    throw bad("its curves have the wrong length");
  }
  const step = wide ? 2 : 1;
  const inAt = tag.at + (wide ? 52 : 48);
  const gridAt = inAt + 3 * inEntries * step;
  const outAt = gridAt + grid ** 3 * 4 * step;
  if (outAt + 4 * outEntries * step > tag.at + tag.size) throw bad("its table is cut off");
  const read = wide ? (at: number) => view.getUint16(at) / 65535 : (at: number) => bytes[at]! / 255;
  const curve = (start: number, entries: number, v: number) => {
    const p = Math.max(0, Math.min(1, v)) * (entries - 1);
    const i = Math.min(entries - 2, Math.floor(p));
    const a = read(start + i * step);
    return a + (read(start + (i + 1) * step) - a) * (p - i);
  };
  const convert: ToCmyk = (r, g, b, out) => {
    const [L, a, bb] = toLab(r, g, b);
    // Version 2 encodes Lab a little differently in its 16-bit tables.
    const encoded = wide
      ? [(L * 652.8) / 65535, ((a + 128) * 256) / 65535, ((bb + 128) * 256) / 65535]
      : [L / 100, (a + 128) / 255, (bb + 128) / 255];
    const at = encoded.map((v, c) => curve(inAt + c * inEntries * step, inEntries, v) * (grid - 1));
    const base = at.map((v) => Math.min(grid - 2, Math.floor(v)));
    const part = at.map((v, c) => v - base[c]!);
    for (let ink = 0; ink < 4; ink++) {
      let sum = 0;
      for (let corner = 0; corner < 8; corner++) {
        const d = [(corner >> 2) & 1, (corner >> 1) & 1, corner & 1];
        const weight = d.reduce((w, on, c) => w * (on ? part[c]! : 1 - part[c]!), 1);
        if (!weight) continue;
        const cell = ((base[0]! + d[0]!) * grid + base[1]! + d[1]!) * grid + base[2]! + d[2]!;
        sum += weight * read(gridAt + (cell * 4 + ink) * step);
      }
      out[ink] = curve(outAt + ink * outEntries * step, outEntries, sum);
    }
  };

  let name = "CMYK profile";
  const description = tags.get("desc");
  if (description && sign(description.at) === "desc") {
    const length = Math.min(view.getUint32(description.at + 8), description.size - 12);
    const text = String.fromCharCode(
      ...bytes.subarray(description.at + 12, description.at + 12 + Math.min(length, 100)),
    ).replace(/\0.*$/s, "");
    if (text) name = text;
  }
  return { name, convert, bytes };
}
