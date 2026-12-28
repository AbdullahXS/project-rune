/** Small colour profiles for files that do not get one from the browser. */
import { adapt, D50, D65, type OutputSpace, times, toXyz } from "../develop/colour.ts";

const NAMES: Record<OutputSpace, string> = { srgb: "sRGB", "display-p3": "Display P3" };

/** An ICC profile, version 4: three primaries, and the curve that sRGB and Display P3 share. */
export function profile(space: OutputSpace): Uint8Array<ArrayBuffer> {
  const m = times(adapt(D65, D50), toXyz[space]);
  const text = (s: string): Uint8Array => {
    const b = new Uint8Array(28 + s.length * 2);
    const v = new DataView(b.buffer);
    b.set([109, 108, 117, 99]);
    v.setUint32(8, 1);
    v.setUint32(12, 12);
    b.set([101, 110, 85, 83], 16);
    v.setUint32(20, s.length * 2);
    v.setUint32(24, 28);
    for (let i = 0; i < s.length; i++) v.setUint16(28 + i * 2, s.charCodeAt(i));
    return b;
  };
  const xyz = (values: readonly number[]): Uint8Array => {
    const b = new Uint8Array(20);
    const v = new DataView(b.buffer);
    b.set([88, 89, 90, 32]);
    values.forEach((n, i) => {
      v.setInt32(8 + i * 4, Math.round(n * 65536));
    });
    return b;
  };
  const curve = new Uint8Array(32);
  const c = new DataView(curve.buffer);
  curve.set([112, 97, 114, 97]);
  c.setUint16(8, 3);
  [2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045].forEach((n, i) => {
    c.setInt32(12 + i * 4, Math.round(n * 65536));
  });
  const column = (i: number) => [m[i] ?? 0, m[i + 3] ?? 0, m[i + 6] ?? 0];
  const parts: [string, Uint8Array][] = [
    ["desc", text(NAMES[space])],
    ["cprt", text("No copyright, use freely")],
    ["wtpt", xyz(D50)],
    ["rXYZ", xyz(column(0))],
    ["gXYZ", xyz(column(1))],
    ["bXYZ", xyz(column(2))],
    ["rTRC", curve],
    ["gTRC", curve],
    ["bTRC", curve],
  ];
  const table = 132 + parts.length * 12;
  const places = new Map<Uint8Array, number>();
  let size = table;
  for (const [, data] of parts) {
    if (places.has(data)) continue;
    places.set(data, size);
    size += (data.length + 3) & ~3;
  }
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  const word = (at: number, s: string) => {
    for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i);
  };
  v.setUint32(0, size);
  v.setUint32(8, 0x04300000);
  word(12, "mntr");
  word(16, "RGB ");
  word(20, "XYZ ");
  // A fixed date: the same picture gives the same file.
  [2026, 1, 1].forEach((n, i) => {
    v.setUint16(24 + i * 2, n);
  });
  word(36, "acsp");
  D50.forEach((n, i) => {
    v.setInt32(68 + i * 4, Math.round(n * 65536));
  });
  v.setUint32(128, parts.length);
  parts.forEach(([tag, data], i) => {
    const at = places.get(data) ?? 0;
    word(132 + i * 12, tag);
    v.setUint32(136 + i * 12, at);
    v.setUint32(140 + i * 12, data.length);
    out.set(data, at);
  });
  return out;
}
