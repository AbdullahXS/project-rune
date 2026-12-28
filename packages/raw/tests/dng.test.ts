import { describe, expect, it } from "vitest";
import { lensData } from "../src/decode/dng.ts";
import { openRaw } from "../src/index.ts";
import { dice, makeDng, text } from "./make.ts";

const W = 50;
const H = 38;
const random = dice(7);
const numbers = (bits: number, n = W * H) =>
  Uint16Array.from({ length: n }, (_, i) =>
    Math.floor(((i % 97) / 97 + random()) * 0.5 * (2 ** bits - 1)),
  );

describe("DNG", () => {
  for (const little of [true, false]) {
    for (const bits of [12, 14, 16] as const) {
      it(`reads plain ${bits}-bit numbers, ${little ? "low" : "high"} byte first`, () => {
        const samples = numbers(bits);
        const p = openRaw(makeDng({ width: W, height: H, samples, bits, little }));
        expect(p.samples).toEqual(samples);
        expect([p.width, p.height, p.white]).toEqual([W, H, 2 ** bits - 1]);
      });
    }
  }
  for (let jpeg = 1; jpeg <= 7; jpeg++) {
    it(`reads lossless JPEG with predictor ${jpeg}, in tiles past the edge`, () => {
      const samples = numbers(14);
      const p = openRaw(makeDng({ width: W, height: H, samples, bits: 14, jpeg, tile: [16, 16] }));
      expect(p.samples).toEqual(samples);
      expect(p.notes).toEqual([]);
    });
  }
  it("reads all sixteen bits of lossless JPEG", () => {
    const samples = Uint16Array.from({ length: W * H }, (_, i) =>
      i % 3 ? 65535 : i % 2 ? 0 : 32768,
    );
    expect(openRaw(makeDng({ width: W, height: H, samples, jpeg: 1 })).samples).toEqual(samples);
  });
  it("reads three colours a pixel", () => {
    const samples = numbers(16, W * H * 3);
    const p = openRaw(makeDng({ width: W, height: H, samples, planes: 3, jpeg: 1 }));
    expect(p.planes).toBe(3);
    expect(p.samples).toEqual(samples);
  });
  it("turns the pattern and black to the sensor's corner, and keeps to the crop", () => {
    const p = openRaw(
      makeDng({
        width: W,
        height: H,
        samples: numbers(12),
        bits: 12,
        more: [
          { tag: 50829, type: 4, values: [1, 2, H - 1, W] },
          { tag: 50713, type: 3, values: [2, 2] },
          { tag: 50714, type: 3, values: [100, 110, 120, 130] },
          { tag: 50717, type: 4, values: [4000] },
          { tag: 50719, type: 4, values: [4, 4] },
          { tag: 50720, type: 4, values: [32, 24] },
        ],
      }),
    );
    expect([...p.mosaic!.colours]).toEqual([1, 2, 0, 1]);
    expect([...p.black.values]).toEqual([120, 130, 100, 110]);
    expect(p.white).toBe(4000);
    expect(p.active).toEqual({ x: 6, y: 5, width: 32, height: 24 });
  });
  it("reads what the camera says about the shot", () => {
    const more = [
      { tag: 274, type: 3, values: [6] },
      { tag: 50730, type: 10, values: [0.5] },
    ];
    const p = openRaw(makeDng({ width: W, height: H, samples: numbers(16), more }));
    expect(p.camera).toMatchObject({ make: "Rune", model: "Test camera" });
    expect([p.orientation, p.baseline]).toEqual([6, 0.5]);
    expect(p.colour.balance).toEqual([2, 1, 1.6]);
    expect(p.colour.matrices[0]!.kelvin).toBe(6504);
  });
  it("applies the table of steps", () => {
    const samples = Uint16Array.from({ length: W * H }, (_, i) => i % 5);
    const more = [{ tag: 50712, type: 3, values: [0, 10, 50, 900] }];
    const p = openRaw(makeDng({ width: W, height: H, samples, more }));
    expect([...p.samples.subarray(0, 5)]).toEqual([0, 10, 50, 900, 900]);
  });
  it("says what it cannot read", () => {
    const make = (more: { tag: number; type: number; values: number[] }[]) => () =>
      openRaw(makeDng({ width: W, height: H, samples: numbers(16), more }));
    expect(make([{ tag: 259, type: 3, values: [34892] }])).toThrow(/packed with loss/);
    expect(make([{ tag: 339, type: 3, values: [3] }])).toThrow(/floating-point/);
    expect(make([{ tag: 33421, type: 3, values: [4, 4] }])).toThrow(/sensor/);
    expect(() => openRaw(new Uint8Array(text("not a photograph at all")))).toThrow(
      /not a RAW file/,
    );
  });
});

describe("lens corrections in a DNG", () => {
  const list = (id: number, body: DataView) => {
    const out = new Uint8Array(20 + body.byteLength);
    const v = new DataView(out.buffer);
    v.setUint32(0, 1);
    v.setUint32(4, id);
    v.setUint32(16, body.byteLength);
    out.set(new Uint8Array(body.buffer), 20);
    return out;
  };
  it("reads the bending of straight lines", () => {
    const v = new DataView(new ArrayBuffer(4 + 48 + 16));
    v.setUint32(0, 1);
    [1, -0.1, 0.02, 0, 0, 0, 0.5, 0.5].forEach((n, i) => {
      v.setFloat64(4 + i * 8, n);
    });
    expect(lensData([list(1, v)])!.warp).toEqual({
      planes: [{ k: [1, -0.1, 0.02, 0], t: [0, 0] }],
      centre: [0.5, 0.5],
    });
  });
  it("does not believe sizes that are not there, or wild numbers", () => {
    const v = new DataView(new ArrayBuffer(76));
    [0, 0, 100, 100, 0, 1, 1, 1, 500, 500].forEach((n, i) => {
      v.setUint32(i * 4, n);
    });
    v.setUint32(72, 1);
    expect(lensData([list(9, v)])).toBeNull();
    expect(lensData([list(1, new DataView(new ArrayBuffer(8)))])).toBeNull();
    expect(lensData([Uint8Array.of(0, 0, 0, 9, 1)])).toBeNull();
  });
});
