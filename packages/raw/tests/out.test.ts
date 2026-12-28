import { describe, expect, it } from "vitest";
import { Bytes } from "../src/bytes.ts";
import { profile } from "../src/out/icc.ts";
import { tiffBand, tiffHead } from "../src/out/tiff.ts";
import { readTiff } from "../src/tiff.ts";

describe("files for other programs", () => {
  it("writes a TIFF of sixteen bits that reads back", () => {
    const [width, height, rows] = [7, 5, 2];
    const pixels = Uint16Array.from({ length: width * height * 4 }, (_, i) => (i * 911) % 65536);
    const icc = profile("display-p3");
    const parts: Uint8Array[] = [
      tiffHead({ width, height, rows, icc, camera: { make: "Rune", model: "Test" } }),
    ];
    for (let y = 0; y < height; y += rows) {
      parts.push(tiffBand(pixels.subarray(y * width * 4, Math.min(height, y + rows) * width * 4)));
    }
    const file = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      file.set(p, at);
      at += p.length;
    }
    const { main } = readTiff(new Bytes(file));
    expect([main.num(256), main.num(257), main.text(272)]).toEqual([width, height, "Test"]);
    expect(main.all(34675, 10000)).toEqual([...icc]);
    const starts = main.all(273);
    const sizes = main.all(279);
    expect((starts.at(-1) ?? 0) + (sizes.at(-1) ?? 0)).toBe(file.length);
    const v = new DataView(file.buffer);
    expect(v.getUint16((starts[1] ?? 0) + 6, true)).toBe(pixels[2 * width * 4 + 4]);
  });
  it("writes profiles whose primaries add up to white", () => {
    for (const space of ["srgb", "display-p3"] as const) {
      const p = profile(space);
      const v = new DataView(p.buffer);
      expect(v.getUint32(0)).toBe(p.length);
      const xyz = (tag: string) => {
        for (let i = 0; i < v.getUint32(128); i++) {
          const e = 132 + i * 12;
          if (String.fromCharCode(...p.subarray(e, e + 4)) !== tag) continue;
          const at = v.getUint32(e + 4);
          return [8, 12, 16].map((k) => v.getInt32(at + k) / 65536);
        }
        throw new Error(tag);
      };
      const [r, g, b, w] = [xyz("rXYZ"), xyz("gXYZ"), xyz("bXYZ"), xyz("wtpt")];
      w.forEach((n, i) => {
        expect((r[i] ?? 0) + (g[i] ?? 0) + (b[i] ?? 0)).toBeCloseTo(n, 3);
      });
      // As published by Apple and the ICC: red of each space under D50.
      expect(r[0]).toBeCloseTo(space === "srgb" ? 0.4361 : 0.5151, 3);
    }
  });
});
