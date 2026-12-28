/** Makes small DNG files, so that the tests need no photograph. */

export interface Tag {
  tag: number;
  /** 1 byte, 2 text, 3 short, 4 long, 5 fraction, 7 bytes, 10 signed fraction, 13 list. */
  type: number;
  values: ArrayLike<number>;
}
const SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 10: 8, 13: 4 };
export const text = (s: string) => Array.from(`${s}\0`, (c) => c.charCodeAt(0));

/** Packs with predictor `how`, table with every size at five bits. */
export function packJpeg(
  samples: ArrayLike<number>,
  width: number,
  height: number,
  parts: number,
  bits: number,
  how = 1,
): number[] {
  const out = [0xff, 0xd8, 0xff, 0xc4, 0, 19 + 17, 0, 0, 0, 0, 0, 17, ...new Array(11).fill(0)];
  for (let i = 0; i <= 16; i++) out.push(i);
  out.push(
    0xff,
    0xc3,
    0,
    8 + parts * 3,
    bits,
    height >> 8,
    height & 255,
    width >> 8,
    width & 255,
    parts,
  );
  for (let i = 0; i < parts; i++) out.push(i, 0x11, 0);
  out.push(0xff, 0xda, 0, 6 + parts * 2, parts);
  for (let i = 0; i < parts; i++) out.push(i, 0);
  out.push(how, 0, 0);
  let acc = 0;
  let have = 0;
  const put = (v: number, n: number) => {
    for (let i = n - 1; i >= 0; i--) {
      acc = (acc << 1) | ((v >> i) & 1);
      if (++have === 8) {
        out.push(acc);
        if (acc === 255) out.push(0);
        acc = 0;
        have = 0;
      }
    }
  };
  const n = width * parts;
  for (let y = 0; y < height; y++) {
    for (let i = 0; i < n; i++) {
      const at = y * n + i;
      const a = samples[at - parts]!;
      const b = samples[at - n]!;
      const c = samples[at - n - parts]!;
      let p: number;
      if (i < parts) p = y ? b : 1 << (bits - 1);
      else if (!y || how === 1) p = a;
      else {
        p = [a, b, c, a + b - c, a + ((b - c) >> 1), b + ((a - c) >> 1), (a + b) >> 1][how - 1]!;
      }
      let d = (samples[at]! - p) & 0xffff;
      if (d > 32768) d -= 65536;
      const size = d === 0 ? 0 : 32 - Math.clz32(Math.abs(d));
      put(size, 5);
      if (size > 0 && size < 16) put(d < 0 ? d + (1 << size) - 1 : d, size);
    }
  }
  while (have) put(1, 1);
  out.push(0xff, 0xd9);
  return out;
}

export interface Plan {
  width: number;
  height: number;
  samples: ArrayLike<number>;
  bits?: 12 | 14 | 16;
  planes?: 1 | 3;
  /** Size of tiles; without it, one strip. */
  tile?: [number, number];
  /** Predictor of lossless JPEG; without it, plain numbers. */
  jpeg?: number;
  little?: boolean;
  more?: Tag[];
}

/** Red, green, green, blue; a camera whose colours are nearly those of sRGB. */
export function makeDng(plan: Plan): Uint8Array {
  const { width, height, samples, bits = 16, planes = 1, tile, jpeg, little = true } = plan;
  const [tw, th] = tile ?? [width, height];
  const parts: number[][] = [];
  for (let ty = 0; ty < height; ty += th) {
    for (let tx = 0; tx < width; tx += tw) {
      const piece: number[] = [];
      for (let y = 0; y < th; y++) {
        for (let x = 0; x < tw * planes; x++) {
          const sy = Math.min(height - 1, ty + y);
          const sx = Math.min(width * planes - 1, tx * planes + x);
          piece.push(samples[sy * width * planes + sx]!);
        }
      }
      if (jpeg) {
        const c = planes === 3 ? 3 : 2;
        parts.push(packJpeg(piece, (tw * planes) / c, th, c, bits, jpeg));
      } else if (bits === 16) {
        parts.push(piece.flatMap((v) => (little ? [v & 255, v >> 8] : [v >> 8, v & 255])));
      } else {
        const bytes: number[] = [];
        for (let y = 0; y < th; y++) {
          let acc = 0;
          let have = 0;
          for (let x = 0; x < tw * planes; x++) {
            acc = (acc << bits) | piece[y * tw * planes + x]!;
            have += bits;
            while (have >= 8) {
              have -= 8;
              bytes.push((acc >> have) & 255);
              acc &= (1 << have) - 1;
            }
          }
          if (have) bytes.push((acc << (8 - have)) & 255);
        }
        parts.push(bytes);
      }
    }
  }
  const own: Tag[] = [
    { tag: 254, type: 4, values: [0] },
    { tag: 256, type: 4, values: [width] },
    { tag: 257, type: 4, values: [height] },
    { tag: 258, type: 3, values: new Array(planes).fill(bits) },
    { tag: 259, type: 3, values: [jpeg ? 7 : 1] },
    { tag: 262, type: 3, values: [planes === 3 ? 34892 : 32803] },
    { tag: 271, type: 2, values: text("Rune") },
    { tag: 272, type: 2, values: text("Test camera") },
    { tag: tile ? 324 : 273, type: 4, values: parts.map(() => 0) },
    { tag: 274, type: 3, values: [1] },
    { tag: 277, type: 3, values: [planes] },
    { tag: tile ? 325 : 279, type: 4, values: parts.map((p) => p.length) },
    { tag: 50706, type: 1, values: [1, 4, 0, 0] },
    {
      tag: 50721,
      type: 10,
      values: [3.2405, -1.5371, -0.4985, -0.9693, 1.876, 0.0416, 0.0556, -0.204, 1.0572],
    },
    { tag: 50728, type: 5, values: [0.5, 1, 0.625] },
    { tag: 50778, type: 3, values: [21] },
  ];
  if (tile) {
    own.push({ tag: 322, type: 4, values: [tw] }, { tag: 323, type: 4, values: [th] });
  } else own.push({ tag: 278, type: 4, values: [height] });
  if (planes === 1) {
    own.push(
      { tag: 33421, type: 3, values: [2, 2] },
      { tag: 33422, type: 1, values: [0, 1, 1, 2] },
    );
  }
  const more = plan.more ?? [];
  const tags = [...own.filter((t) => !more.some((m) => m.tag === t.tag)), ...more];
  tags.sort((a, b) => a.tag - b.tag);

  const table = 8 + 2 + tags.length * 12 + 4;
  let spare = table;
  const places = tags.map((t) => {
    const bytes = SIZE[t.type]! * t.values.length;
    if (bytes <= 4) return -1;
    const at = spare;
    spare += bytes + (bytes & 1);
    return at;
  });
  const total = spare + parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  out.set(little ? [73, 73] : [77, 77]);
  v.setUint16(2, 42, little);
  v.setUint32(4, 8, little);
  v.setUint16(8, tags.length, little);
  let at = spare;
  const where = parts.map((p) => {
    out.set(p, at);
    at += p.length;
    return at - p.length;
  });
  tags.forEach((t, i) => {
    const e = 10 + i * 12;
    v.setUint16(e, t.tag, little);
    v.setUint16(e + 2, t.type, little);
    v.setUint32(e + 4, t.values.length, little);
    const values = t.tag === 273 || t.tag === 324 ? where : t.values;
    let p = places[i]!;
    if (p < 0) p = e + 8;
    else v.setUint32(e + 8, p, little);
    for (let k = 0; k < values.length; k++) {
      const q = p + k * SIZE[t.type]!;
      const n = values[k]!;
      if (t.type === 3) v.setUint16(q, n, little);
      else if (t.type === 4 || t.type === 13) v.setUint32(q, n, little);
      else if (t.type === 5 || t.type === 10) {
        v.setInt32(q, Math.round(n * 10000), little);
        v.setInt32(q + 4, 10000, little);
      } else out[q] = n;
    }
  });
  return out;
}

/** The same numbers on every run. */
export function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
