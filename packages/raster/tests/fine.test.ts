import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { converterFine } from "../src/icc.ts";
import {
  Editor,
  fineOf,
  fromPixels16,
  hasFine,
  isFine,
  neutral,
  openLayers,
  type Picture,
  picture,
  pixelLayer,
  Refusal,
  readPng16,
  readProfile,
  saveLayers,
  writePng16,
} from "../src/index.ts";
import { readPsd, writePsd } from "../src/psd.ts";
import { p3Profile } from "./helpers.ts";

const W = 300;
const H = 20;
/** A ramp so slow that 8 bits have only a few steps of it. */
const ramp = () =>
  Uint16Array.from({ length: W * H * 4 }, (_, i) =>
    i % 4 === 3 ? 65535 : 4000 + ((i >> 2) % W) * 5 + (i % 4) * 100,
  );
const scene = (): Picture =>
  picture(W, H, [pixelLayer("Ramp", fromPixels16(ramp(), { x: 0, y: 0, width: W, height: H }))]);
const all = { x: 0, y: 0, width: W, height: H };
const distinct = (px: ArrayLike<number>) => {
  const seen = new Set<number>();
  for (let i = 0; i < W * 4; i += 4) seen.add(px[i] as number);
  return seen.size;
};

describe("16 bits a channel", () => {
  it("come out as they went in, through adjustments and filters", () => {
    const e = new Editor(scene());
    expect(hasFine(e.picture)).toBe(true);
    expect(e.renderFine(all)).toEqual(ramp());
    const levels = neutral("levels") as Extract<ReturnType<typeof neutral>, { type: "levels" }>;
    e.addAdjust({ ...levels, rgb: { ...levels.rgb, inWhite: 0.1 } });
    // Drawn out ten times, 8 bits would have six steps here.
    expect(distinct(e.renderFine(all))).toBeGreaterThan(280);
    expect(distinct(e.render(all, 0))).toBeLessThan(70);
    e.setFilters(e.picture.root[0] as string, [{ type: "gaussian", on: true, radius: 2 }]);
    expect(distinct(e.renderFine(all))).toBeGreaterThan(280);
  });
  it("stay when layers are joined, and end where somebody paints", () => {
    const e = new Editor(scene());
    e.addLayer();
    e.selectShape("rectangle", { x: 0, y: 0, width: 5, height: 5 }, { how: "replace" });
    e.fill("#ff0000");
    e.selectNone();
    e.flatten();
    expect(distinct(e.renderFine({ ...all, y: 10, height: 1 }))).toBe(W);
    e.selectShape("rectangle", { x: 0, y: 0, width: 5, height: 5 }, { how: "replace" });
    e.fill("#00ff00");
    const l = e.picture.layers[e.active];
    const tiles = l?.kind === "pixels" ? [...l.surface.tiles.values()] : [];
    // Two tiles across: the one painted on has 8 bits now, the other is as it was.
    expect(tiles.filter(fineOf)).toHaveLength(1);
    expect(tiles).toHaveLength(2);
  });
  it("survive the layers file and a Photoshop file", async () => {
    const e = new Editor(scene());
    const back = await openLayers(await saveLayers(e.picture, e.active, null), null);
    if (!back.ok) throw new Error(back.message);
    expect(new Editor(back.picture).renderFine(all)).toEqual(ramp());
    const { bytes, notes } = writePsd(e.picture, e.reader);
    expect(notes).toEqual([]);
    expect(new DataView(bytes.buffer, bytes.byteOffset).getUint16(22)).toBe(16);
    const psd = readPsd(bytes);
    expect(psd.notes).toEqual([]);
    expect(new Editor(psd.picture).renderFine(all)).toEqual(ramp());
  });
});

describe("PNG with 16 bits", () => {
  it("is written and read without loss, with its colours", async () => {
    const e = new Editor(scene());
    const plain = await writePng16(W, H, (r) => e.renderFine(r));
    const back = await readPng16(plain);
    expect(back).toMatchObject({ width: W, height: H, space: "srgb" });
    expect(new Editor(picture(W, H, [pixelLayer("A", back.surface)])).renderFine(all)).toEqual(
      ramp(),
    );
    const wide = await readPng16(await writePng16(W, H, (r) => e.renderFine(r), p3Profile()));
    expect(wide.space).toBe("display-p3");
    expect(isFine(wide.surface)).toBe(true);
    // A grey is the same grey in both, to a step or two of 65536.
    const grey = Uint16Array.of(5000, 5000, 5000, 65535, 40000, 40000, 40000, 65535);
    const profile = readProfile(p3Profile());
    if (!profile) throw new Error("No profile");
    converterFine(profile, "srgb")?.(grey);
    const was = [5000, 5000, 5000, 65535, 40000, 40000, 40000, 65535];
    expect(Math.max(...was.map((v, i) => Math.abs((grey[i] as number) - v)))).toBeLessThan(40);
  });
  it("is refused when it is damaged or lies about its size", async () => {
    const e = new Editor(scene());
    const good = new Uint8Array(
      await (await writePng16(W, H, (r) => e.renderFine(r))).arrayBuffer(),
    );
    const cut = new Blob([good.slice(0, good.length - 60)]);
    await expect(readPng16(cut)).rejects.toThrow(Refusal);
    const tall = good.slice();
    new DataView(tall.buffer).setUint32(20, 15_000);
    await expect(readPng16(new Blob([tall]))).rejects.toThrow("damaged");
    const huge = good.slice();
    new DataView(huge.buffer).setUint32(16, 2_000_000_000);
    await expect(readPng16(new Blob([huge]))).rejects.toThrow(Refusal);
  });
  it("reads every way a row can be told", async () => {
    // Grey with opacity, one row for each filter; worked out here the plain way.
    const [w, h] = [6, 5];
    const value = (x: number, y: number, c: number) => (x * 9973 + y * 7001 + c * 311) & 0xffff;
    const rows: number[][] = Array.from({ length: h }, (_, y) =>
      Array.from({ length: w * 4 }, (_, i) => {
        const v = value(i >> 2, y, (i >> 1) & 1);
        return i & 1 ? v & 255 : v >> 8;
      }),
    );
    const packed: number[] = [];
    for (let y = 0; y < h; y++) {
      packed.push(y);
      for (let i = 0; i < w * 4; i++) {
        const a = i >= 4 ? (rows[y]?.[i - 4] as number) : 0;
        const b = rows[y - 1]?.[i] ?? 0;
        const c = i >= 4 ? (rows[y - 1]?.[i - 4] ?? 0) : 0;
        const p = a + b - c;
        const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
        const guess = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][y];
        packed.push(((rows[y]?.[i] as number) - (guess as number)) & 255);
      }
    }
    const part = (kind: string, data: Uint8Array) => {
      const out = Buffer.alloc(data.length + 12);
      out.writeUInt32BE(data.length);
      out.write(kind, 4, "latin1");
      out.set(data, 8);
      return out;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(w);
    head.writeUInt32BE(h, 4);
    head.set([16, 4, 0, 0, 0], 8);
    const file = new Blob([
      Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
      part("IHDR", head),
      part("IDAT", deflateSync(Uint8Array.from(packed))),
      part("IEND", new Uint8Array()),
    ]);
    const { surface } = await readPng16(file);
    const px = new Editor(picture(w, h, [pixelLayer("A", surface)]));
    for (const tile of surface.tiles.values()) {
      const fine = fineOf(tile) as Uint16Array;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (y * 256 + x) * 4;
          const [v, a] = [value(x, y, 0), value(x, y, 1)];
          expect([...fine.subarray(i, i + 4)]).toEqual([v, v, v, a]);
        }
    }
    expect(px.picture.width).toBe(w);
  });
});
