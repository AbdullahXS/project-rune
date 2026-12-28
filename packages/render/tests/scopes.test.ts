import { describe, expect, it } from "vitest";
import { countPicture, vectorPlace } from "../src/scopes/count.ts";
import { drawScope } from "../src/scopes/draw.ts";

const picture = (w: number, h: number, f: (x: number, y: number) => [number, number, number]) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data.set([...f(x, y), 255], (y * w + x) * 4);
  return data;
};
/** Share of pixels that are in another level than they should be. */
const apart = (a: Uint32Array, b: Uint32Array) => {
  const sum = (l: Uint32Array) => l.reduce((s, v) => s + v, 0);
  const [sa, sb] = [sum(a), sum(b)];
  return a.reduce((s, v, i) => s + Math.abs(v / sa - (b[i] as number) / sb), 0) / 2;
};

describe("scopes", () => {
  it("count every pixel in its column, level and colour", () => {
    const n = countPicture(
      picture(4, 2, (x) => (x < 2 ? [255, 0, 0] : [128, 128, 128])),
      4,
      2,
    );
    expect(n.pixels).toBe(8);
    expect(n.levels.r[255]).toBe(4);
    expect(n.columns.r[255]).toBe(2);
    expect(n.columns.y[(128 << 8) | 128]).toBe(2);
    expect(n.vector[128 * 256 + 128]).toBe(4);
    const [x, y] = vectorPlace(255, 0, 0);
    let around = 0;
    for (const dy of [-1, 0, 1]) {
      for (const dx of [-1, 0, 1]) {
        around += n.vector[(Math.floor(y * 256) + dy) * 256 + Math.floor(x * 256) + dx] ?? 0;
      }
    }
    expect(around).toBe(4);
    expect([n.black, n.white]).toEqual([0.5, 0.5]);
  });

  it("leave out what is not there", () => {
    expect(countPicture(new Uint8ClampedArray(400), 10, 10).pixels).toBe(0);
  });

  it("are not fooled by fine patterns in a large picture", () => {
    // Woven cloth in 4K with bright sparks: the case in which reading every n-th pixel fails.
    const [w, h] = [3840, 2160];
    const data = picture(w, h, (x, y) => {
      const v = 40 + (x % 4) * 30 + (y % 4) * 20 + ((x >> 6) % 8) * 4;
      return (x * 7 + y * 13) % 997 === 0 ? [255, 255, 255] : [v, v >> 1, 255 - v];
    });
    const exact = countPicture(data, w, h, w * h);
    const most = 600_000;
    const ours = countPicture(data, w, h, most);
    // The simple way, with as many pixels.
    const step = Math.ceil(Math.sqrt((w * h) / most));
    const [sw, sh] = [Math.ceil(w / step), Math.ceil(h / step)];
    const plain = new Uint8ClampedArray(sw * sh * 4);
    // Averaging, as drawing the picture smaller does, invents colours that are not in it.
    const small = new Uint8ClampedArray(sw * sh * 4);
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++)
        for (let c = 0; c < 4; c++) {
          const at = (y * step * w + x * step) * 4 + c;
          plain[(y * sw + x) * 4 + c] = data[at] as number;
          let sum = 0;
          for (let k = 0; k < step * step; k++) {
            const [px, py] = [
              Math.min(w - 1, x * step + (k % step)),
              Math.min(h - 1, y * step + Math.floor(k / step)),
            ];
            sum += data[(py * w + px) * 4 + c] as number;
          }
          small[(y * sw + x) * 4 + c] = sum / step ** 2;
        }
    const off = {
      ours: apart(ours.levels.r, exact.levels.r),
      everyNth: apart(countPicture(plain, sw, sh).levels.r, exact.levels.r),
      shrunk: apart(countPicture(small, sw, sh).levels.r, exact.levels.r),
    };
    console.info(`misplaced, ${ours.pixels} of ${w * h} pixels:`, off);
    expect(off.ours).toBeLessThan(0.02);
    expect(off.everyNth).toBeGreaterThan(0.3);
    expect(off.shrunk).toBeGreaterThan(0.3);
    expect(Math.abs(ours.white - exact.white)).toBeLessThan(0.0005);
  }, 60_000);

  it("show a single stray pixel", () => {
    const data = picture(200, 100, (x, y) =>
      x === 150 && y === 50 ? [255, 255, 255] : [20, 20, 20],
    );
    const n = countPicture(data, 200, 100);
    const colours = { text: [9, 9, 9], red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1] } as const;
    const { data: out, width } = drawScope("waveform", n, colours);
    expect(out[(0 * width + 192) * 4 + 3]).toBeGreaterThan(40);
    expect(drawScope("parade", n, colours).width).toBe(768);
    expect(drawScope("histogram", n, colours).data.some((v) => v > 0)).toBe(true);
    expect(drawScope("vector", n, colours).data[(128 * 256 + 128) * 4 + 3]).toBeGreaterThan(200);
  });
});
