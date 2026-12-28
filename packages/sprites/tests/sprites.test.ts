import { describe, expect, it } from "vitest";
import {
  animations,
  blank,
  describeSheet,
  enlarge,
  type Frame,
  findSprites,
  gridCells,
  guessGrid,
  makeSheet,
  onion,
  type Pixels,
  pack,
  quarter,
  readSheet,
  SHEET,
  shelves,
  solid,
  stamp,
  takeFrames,
} from "../src/index.ts";

const chance = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const noise = (w: number, h: number, seed: number): Pixels => {
  const next = chance(seed);
  const p = blank(w, h);
  for (let i = 0; i < p.data.length; i++) p.data[i] = i % 4 === 3 ? 255 : next() * 256;
  return p;
};
const inside = (w: number, h: number, part: Pixels, x: number, y: number) => {
  const p = blank(w, h);
  stamp(p, part, x, y);
  return p;
};
const same = (a: Pixels, b: Pixels) =>
  a.width === b.width && a.height === b.height && Buffer.from(a.data).equals(Buffer.from(b.data));

describe("packing", () => {
  const sets: Record<string, { w: number; h: number }[]> = {};
  for (const [name, least, most, count] of [
    ["small", 8, 32, 200],
    ["mixed", 8, 128, 150],
    ["wild", 4, 256, 80],
    ["few", 20, 90, 12],
    ["many", 6, 40, 1200],
  ] as const) {
    const next = chance(count);
    const one = () => least + Math.floor(next() * (most - least));
    sets[name] = Array.from({ length: count }, () => ({ w: one(), h: one() }));
  }
  sets.tall = Array.from({ length: 60 }, (_, i) => ({ w: 10 + (i % 7), h: 40 + ((i * 13) % 80) }));

  it("nothing overlaps, and the sheet is fuller than with shelves", () => {
    const lines: string[] = [];
    let [ours, simple] = [0, 0];
    for (const [name, sizes] of Object.entries(sets)) {
      const area = sizes.reduce((sum, s) => sum + s.w * s.h, 0);
      const got = pack(sizes, { side: 4096 })!;
      const taken = new Uint8Array(got.width * got.height);
      got.rects.forEach((r, i) => {
        expect([r.w, r.h]).toEqual([sizes[i]!.w, sizes[i]!.h]);
        expect(r.x + r.w).toBeLessThanOrEqual(got.width);
        expect(r.y + r.h).toBeLessThanOrEqual(got.height);
        let hit = 0;
        for (let y = r.y; y < r.y + r.h; y++) {
          for (let x = r.x; x < r.x + r.w; x++) hit += (taken[y * got.width + x] as number)++;
        }
        expect(hit).toBe(0);
      });
      const shelf = shelves(sizes, 4096)!;
      const [a, b] = [area / (got.width * got.height), area / (shelf.w * shelf.h)];
      lines.push(`${name} ${(a * 100).toFixed(1)}% (shelves ${(b * 100).toFixed(1)}%)`);
      expect(a).toBeGreaterThan(b);
      ours += a;
      simple += b;
    }
    process.stdout.write(`measured: sheet filled: ${lines.join(", ")}\n`);
    expect(ours / simple).toBeGreaterThan(1.05);
  }, 60_000);

  it("equal frames fill the sheet completely; limits are kept", () => {
    const cells = Array.from({ length: 24 }, () => ({ w: 32, h: 32 }));
    const got = pack(cells, { side: 4096 })!;
    expect(got.width * got.height).toBe(24 * 1024);
    const two = pack(sets.mixed!, { side: 4096, power: true })!;
    for (const v of [two.width, two.height]) expect(Math.log2(v) % 1).toBe(0);
    expect(pack([{ w: 100, h: 10 }], { side: 64 })).toBeNull();
    expect(pack(cells, { side: 128 })).toBeNull();
    // Turned, the long one fits.
    expect(pack([{ w: 10, h: 100 }], { side: 100, turn: true })).not.toBeNull();
  });
});

describe("a sheet and its description", () => {
  const frames: Frame[] = [
    { name: "walk_1.png", duration: 80, pixels: inside(24, 30, noise(9, 21, 1), 5, 4) },
    { name: "walk_2.png", duration: 120, pixels: inside(24, 30, noise(17, 8, 2), 0, 22) },
    // The same pixels elsewhere in the frame.
    { name: "jump_1.png", duration: 100, pixels: inside(24, 30, noise(9, 21, 1), 12, 0) },
    { name: "jump_2.png", duration: 100, pixels: blank(24, 30) },
  ];

  it.each([
    [{}],
    [{ trim: false }],
    [{ turn: true, extrude: 2, gap: 3 }],
    [{ power: true, merge: false }],
  ])("come back as the same frames with %o", (more) => {
    for (const style of ["names", "list"] as const) {
      const made = makeSheet(frames, { ...SHEET, ...more })!;
      const text = describeSheet(
        {
          image: "hero.png",
          size: { w: made.pixels.width, h: made.pixels.height },
          frames: made.frames,
          animations: animations(frames.map((f) => f.name)),
        },
        style,
      );
      const read = readSheet(text);
      expect(read.image).toBe("hero.png");
      expect(read.animations).toEqual([
        { name: "walk", from: 0, to: 1 },
        { name: "jump", from: 2, to: 3 },
      ]);
      const back = takeFrames(made.pixels, read.frames);
      back.forEach((f, i) => {
        expect(f.name).toBe(frames[i]!.name);
        expect(f.duration).toBe(frames[i]!.duration);
        expect(same(f.pixels, frames[i]!.pixels)).toBe(true);
      });
    }
  });

  it("stores equal frames once, and repeats edges", () => {
    const made = makeSheet(frames, { ...SHEET, extrude: 1 })!;
    expect(made.frames[0]!.rect).toEqual(made.frames[2]!.rect);
    const { x, y } = made.frames[0]!.rect;
    const at = (u: number, v: number) => [
      ...made.pixels.data.subarray(
        (v * made.pixels.width + u) * 4,
        (v * made.pixels.width + u) * 4 + 4,
      ),
    ];
    expect(at(x - 1, y - 1)).toEqual(at(x, y));
  });

  it("refuses what is not a sheet, and places outside the picture", () => {
    for (const text of ["", "[]", "{}", '{"frames":{}}', '{"frames":[{"frame":{"x":-1}}]}']) {
      expect(() => readSheet(text)).toThrow();
    }
    const huge = { frames: [{ frame: { x: 0, y: 0, w: 1e9, h: 5 } }] };
    expect(() => readSheet(JSON.stringify(huge))).toThrow();
    const out = readSheet(JSON.stringify({ frames: { a: { frame: { x: 9, y: 0, w: 4, h: 4 } } } }));
    expect(() => takeFrames(blank(10, 10), out.frames)).toThrow("outside");
    const bomb = {
      frames: Array.from({ length: 200 }, () => ({
        frame: { x: 0, y: 0, w: 1, h: 1 },
        sourceSize: { w: 32768, h: 32768 },
      })),
    };
    expect(() => takeFrames(blank(4, 4), readSheet(JSON.stringify(bomb)).frames)).toThrow("large");
  });

  it("two frames with one name stay two", () => {
    const twice = [frames[0]!, { ...frames[1]!, name: "walk_1.png" }];
    const made = makeSheet(twice, SHEET)!;
    const d = { image: "", size: { w: 1, h: 1 }, frames: made.frames, animations: [] };
    expect(readSheet(describeSheet(d, "names")).frames).toHaveLength(2);
  });
});

describe("a sheet without a description", () => {
  const sheet = blank(128, 64);
  for (let i = 0; i < 7; i++) {
    stamp(sheet, noise(20 + i, 24, i), (i % 4) * 32 + 2, Math.floor(i / 4) * 32 + 3);
  }

  it("finds the size of the cells and leaves empty ones out", () => {
    const grid = guessGrid(sheet)!;
    expect(grid).toMatchObject({ w: 32, h: 32 });
    expect(gridCells(sheet, grid)).toHaveLength(7);
    expect(gridCells(sheet, grid, false)).toHaveLength(8);
    expect(guessGrid(noise(40, 40, 1))).toBeNull();
  });

  it("finds separate shapes in reading order, and joins near parts", () => {
    const found = findSprites(sheet);
    expect(found).toHaveLength(7);
    expect(found[0]).toEqual({ x: 2, y: 3, w: 20, h: 24 });
    expect(found[4]).toMatchObject({ x: 2, y: 35 });
    const parts = blank(20, 20);
    stamp(parts, noise(4, 4, 1), 2, 2);
    stamp(parts, noise(4, 4, 1), 2, 9);
    expect(findSprites(parts, 1)).toHaveLength(2);
    expect(findSprites(parts, 4)).toEqual([{ x: 2, y: 2, w: 4, h: 11 }]);
    // A ring closes only in its last row.
    const ring = blank(9, 9);
    for (let i = 1; i < 8; i++) {
      for (const [x, y] of [
        [i, 1],
        [i, 7],
        [1, i],
        [7, i],
      ] as const)
        stamp(ring, noise(1, 1, 5), x, y);
    }
    expect(findSprites(ring)).toEqual([{ x: 1, y: 1, w: 7, h: 7 }]);
  });
});

describe("pixels", () => {
  it("turn there and back, grow in clean squares, know their solid part", () => {
    const p = noise(5, 3, 9);
    expect(same(quarter(quarter(p), true), p)).toBe(true);
    // The top left corner goes to the top right.
    expect([...quarter(p).data.subarray(2 * 4, 3 * 4)]).toEqual([...p.data.subarray(0, 4)]);
    const big = enlarge(p, 3);
    expect([big.width, big.height]).toEqual([15, 9]);
    expect([...big.data.subarray((4 * 15 + 4) * 4, (4 * 15 + 4) * 4 + 4)]).toEqual([
      ...p.data.subarray((5 + 1) * 4, (5 + 1) * 4 + 4),
    ]);
    expect(solid(blank(4, 4))).toBeNull();
    expect(solid(inside(10, 10, p, 4, 6))).toEqual({ x: 4, y: 6, w: 5, h: 3 });
  });

  it("onion skin: neighbours are faint, red before and blue after, never over the frame", () => {
    const dot = (x: number) => {
      const p = blank(4, 1);
      p.data.set([128, 128, 128, 255], x * 4);
      return p;
    };
    const { data } = onion(dot(1), [dot(0), dot(1)], [dot(2)]);
    const at = (x: number) => [...data.subarray(x * 4, x * 4 + 4)] as number[];
    expect(at(1)).toEqual([128, 128, 128, 255]);
    expect(at(0)[3]).toBeGreaterThan(80);
    expect(at(0)[3]).toBeLessThan(160);
    expect(at(0)[0]).toBeGreaterThan(at(0)[2]!);
    expect(at(2)[2]).toBeGreaterThan(at(2)[0]!);
    expect(at(3)[3]).toBe(0);
  });
});
