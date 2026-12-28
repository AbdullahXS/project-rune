/**
 * JPEG of our own, because the browser's encoder offers only a quality: here the colour sampling
 * and progressive order can be chosen, and the size in dots per inch is written.
 */
import { Bytes, checkRaster, type Raster } from "./bytes.ts";

export type Chroma = "4:4:4" | "4:2:2" | "4:2:0";

export interface JpegOptions {
  /** 1 to 100. */
  quality?: number;
  chroma?: Chroma;
  /** Coarse first, then fine: the whole picture shows early on a slow connection. */
  progressive?: boolean;
  dpi?: number | undefined;
  /** An RGB colour profile for numbers that are not sRGB. */
  icc?: Uint8Array | undefined;
  comment?: string | undefined;
}

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20,
  13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52,
  45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

// Tables of the JPEG standard, annex K.
const LUMA = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113,
  92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];
const CHROMA_TABLE = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99,
  47, 66, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
];

const hex = (s: string) => s.match(/../g)!.map((h) => Number.parseInt(h, 16));
const DC_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const HUFFMAN = {
  dcLuma: { counts: [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], values: DC_VALUES },
  dcChroma: { counts: [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], values: DC_VALUES },
  acLuma: {
    counts: [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d],
    values: hex(
      "01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa",
    ),
  },
  acChroma: {
    counts: [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77],
    values: hex(
      "000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa",
    ),
  },
};

interface Code {
  code: number;
  length: number;
}

function codes({ counts, values }: { counts: number[]; values: number[] }): Code[] {
  const out: Code[] = [];
  let code = 0;
  let at = 0;
  counts.forEach((count, i) => {
    for (let k = 0; k < count; k++) out[values[at++]!] = { code: code++, length: i + 1 };
    code <<= 1;
  });
  return out;
}

const COS = Float64Array.from(
  { length: 64 },
  (_, i) =>
    Math.cos(((2 * (i % 8) + 1) * Math.floor(i / 8) * Math.PI) / 16) *
    (i < 8 ? Math.SQRT1_2 : 1) *
    0.5,
);

/** The forward cosine transform of one block, rows then columns. */
function transform(block: Float64Array, work: Float64Array): void {
  for (let pass = 0; pass < 2; pass++) {
    const [from, to] = pass === 0 ? [block, work] : [work, block];
    for (let line = 0; line < 8; line++) {
      for (let u = 0; u < 8; u++) {
        let sum = 0;
        for (let x = 0; x < 8; x++) {
          sum += from[pass === 0 ? line * 8 + x : x * 8 + line]! * COS[u * 8 + x]!;
        }
        to[pass === 0 ? line * 8 + u : u * 8 + line] = sum;
      }
    }
  }
}

interface Plane {
  h: number;
  v: number;
  /** Blocks across and down, filled up to whole units. */
  across: number;
  down: number;
  /** Blocks that hold picture, which a scan of this plane alone runs through. */
  ownAcross: number;
  ownDown: number;
  blocks: Int16Array;
  table: number;
}

export function writeJpeg(raster: Raster, options: JpegOptions = {}): Uint8Array {
  checkRaster(raster);
  const { width, height, data } = raster;
  if (width > 65535 || height > 65535) throw new Error("A JPEG can be 65 535 pixels a side.");
  const quality = Math.max(1, Math.min(100, Math.round(options.quality ?? 90)));
  const { chroma = "4:2:0", progressive = false } = options;
  const scale = quality < 50 ? 5000 / quality : 200 - quality * 2;
  const tables = [LUMA, CHROMA_TABLE].map((t) =>
    t.map((v) => Math.max(1, Math.min(255, Math.floor((v * scale + 50) / 100)))),
  );
  const hMax = chroma === "4:4:4" ? 1 : 2;
  const vMax = chroma === "4:2:0" ? 2 : 1;
  const unitsAcross = Math.ceil(width / (8 * hMax));
  const unitsDown = Math.ceil(height / (8 * vMax));

  const block = new Float64Array(64);
  const work = new Float64Array(64);
  const planes: Plane[] = [0, 1, 2].map((c) => {
    const h = c === 0 ? hMax : 1;
    const v = c === 0 ? vMax : 1;
    const across = unitsAcross * h;
    const down = unitsDown * v;
    const stepX = hMax / h;
    const stepY = vMax / v;
    const blocks = new Int16Array(across * down * 64);
    const table = c === 0 ? 0 : 1;
    const [kr, kg, kb, add] = [
      [0.299, 0.587, 0.114, -128],
      [-0.168736, -0.331264, 0.5, 0],
      [0.5, -0.418688, -0.081312, 0],
    ][c]!;
    for (let by = 0; by < down; by++) {
      for (let bx = 0; bx < across; bx++) {
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            let sum = 0;
            for (let dy = 0; dy < stepY; dy++) {
              for (let dx = 0; dx < stepX; dx++) {
                const px = Math.min(width - 1, (bx * 8 + x) * stepX + dx);
                const py = Math.min(height - 1, (by * 8 + y) * stepY + dy);
                const i = (py * width + px) * 4;
                sum += data[i]! * kr! + data[i + 1]! * kg! + data[i + 2]! * kb! + add!;
              }
            }
            block[y * 8 + x] = sum / (stepX * stepY);
          }
        }
        transform(block, work);
        const at = (by * across + bx) * 64;
        for (let z = 0; z < 64; z++) {
          const i = ZIGZAG[z]!;
          const value = Math.round(block[i]! / tables[table]![i]!);
          blocks[at + z] = z === 0 ? value : Math.max(-1023, Math.min(1023, value));
        }
      }
    }
    return {
      h,
      v,
      across,
      down,
      ownAcross: Math.ceil(Math.ceil((width * h) / hMax) / 8),
      ownDown: Math.ceil(Math.ceil((height * v) / vMax) / 8),
      blocks,
      table,
    };
  });

  const out = new Bytes().u16(0xffd8);
  const marker = (code: number, body: Uint8Array) => {
    out
      .u16(code)
      .u16(body.length + 2)
      .put(body);
  };
  const dpi = options.dpi ? Math.min(65535, Math.round(options.dpi)) : 0;
  marker(
    0xffe0,
    new Bytes()
      .text("JFIF\0")
      .u16(0x0102)
      .u8(dpi ? 1 : 0)
      .u16(dpi || 1)
      .u16(dpi || 1)
      .u16(0)
      .done(),
  );
  if (options.icc) {
    // In pieces, because a marker holds at most 65533 bytes.
    const most = 65519;
    const count = Math.ceil(options.icc.length / most);
    for (let i = 0; i < count; i++) {
      const piece = options.icc.subarray(i * most, (i + 1) * most);
      marker(
        0xffe2,
        new Bytes()
          .text("ICC_PROFILE\0")
          .u8(i + 1)
          .u8(count)
          .put(piece)
          .done(),
      );
    }
  }
  if (options.comment) marker(0xfffe, new TextEncoder().encode(options.comment).subarray(0, 60000));
  tables.forEach((t, i) => {
    marker(
      0xffdb,
      new Bytes()
        .u8(i)
        .put(ZIGZAG.map((z) => t[z]!))
        .done(),
    );
  });
  const frame = new Bytes().u8(8).u16(height).u16(width).u8(3);
  planes.forEach((p, i) => {
    frame
      .u8(i + 1)
      .u8((p.h << 4) | p.v)
      .u8(p.table);
  });
  marker(progressive ? 0xffc2 : 0xffc0, frame.done());
  const sets = [HUFFMAN.dcLuma, HUFFMAN.dcChroma, HUFFMAN.acLuma, HUFFMAN.acChroma];
  [0x00, 0x01, 0x10, 0x11].forEach((id, i) => {
    marker(0xffc4, new Bytes().u8(id).put(sets[i]!.counts).put(sets[i]!.values).done());
  });
  const [dcLuma, dcChroma, acLuma, acChroma] = sets.map(codes) as [Code[], Code[], Code[], Code[]];

  let bits = 0;
  let held = 0;
  const put = (code: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) {
      bits = (bits << 1) | ((code >> i) & 1);
      if (++held === 8) {
        out.u8(bits);
        if (bits === 0xff) out.u8(0);
        bits = 0;
        held = 0;
      }
    }
  };
  const value = (table: Code[], run: number, v: number) => {
    let size = 0;
    for (let a = Math.abs(v); a; a >>= 1) size++;
    const symbol = table[(run << 4) | size]!;
    put(symbol.code, symbol.length);
    if (size) put(v < 0 ? v + (1 << size) - 1 : v, size);
  };

  /** One pass over the chosen planes and coefficients. */
  const scan = (which: number[], from: number, to: number) => {
    const head = new Bytes().u8(which.length);
    for (const c of which) head.u8(c + 1).u8(c === 0 ? 0x00 : 0x11);
    marker(0xffda, head.u8(from).u8(to).u8(0).done());
    const last = [0, 0, 0];
    const code = (c: number, bx: number, by: number) => {
      const p = planes[c]!;
      const at = (by * p.across + bx) * 64;
      if (from === 0) {
        value(c === 0 ? dcLuma : dcChroma, 0, p.blocks[at]! - last[c]!);
        last[c] = p.blocks[at]!;
      }
      const ac = c === 0 ? acLuma : acChroma;
      let run = 0;
      for (let z = Math.max(1, from); z <= to; z++) {
        const v = p.blocks[at + z]!;
        if (v === 0) {
          run++;
          continue;
        }
        for (; run > 15; run -= 16) put(ac[0xf0]!.code, ac[0xf0]!.length);
        value(ac, run, v);
        run = 0;
      }
      if (run) put(ac[0]!.code, ac[0]!.length);
    };
    if (which.length === 1) {
      const p = planes[which[0]!]!;
      for (let by = 0; by < p.ownDown; by++) {
        for (let bx = 0; bx < p.ownAcross; bx++) code(which[0]!, bx, by);
      }
    } else {
      for (let my = 0; my < unitsDown; my++) {
        for (let mx = 0; mx < unitsAcross; mx++) {
          for (const c of which) {
            const p = planes[c]!;
            for (let v = 0; v < p.v; v++) {
              for (let h = 0; h < p.h; h++) code(c, mx * p.h + h, my * p.v + v);
            }
          }
        }
      }
    }
    // The scan ends on a whole byte, filled with ones.
    if (held) put(0x7f, 8 - held);
  };

  if (progressive) {
    scan([0, 1, 2], 0, 0);
    for (const [from, to] of [
      [1, 5],
      [6, 63],
    ] as const) {
      for (const c of [0, 1, 2]) scan([c], from, to);
    }
  } else scan([0, 1, 2], 0, 63);
  return out.u16(0xffd9).done();
}
