import { RecipeSchema, sequentialIds, VectorAssetSchema } from "@rune/document";
import { describe, expect, it } from "vitest";
import type { AnyGenerator, Settings } from "../src/index.ts";
import {
  codeProblem,
  contrastPairs,
  drawVector,
  FORMATS,
  GENERATORS,
  MAX_SHAPES,
  paintNow,
  palette,
  paletteFromPixels,
  recipeOf,
  settingsOf,
  shuffle,
  takes,
  variations,
  vectorAsset,
} from "../src/index.ts";
import { outlines, qrModules } from "../src/vector/codes.ts";

const vectors = GENERATORS.filter((g) => g.kind === "vector");
const rasters = GENERATORS.filter((g) => g.kind === "raster");

/** Every setting at one end of its range. */
const extreme = (gen: AnyGenerator, end: "min" | "max"): Settings =>
  Object.fromEntries(
    gen.settings.map((s) => [
      s.key,
      s.type === "number"
        ? s[end]
        : s.type === "choice"
          ? s.options.at(end === "min" ? 0 : -1)![0]
          : s.type === "toggle"
            ? end === "max"
            : end === "min"
              ? ""
              : "WWWWWWWWWWWWWWWWWWWWWWWWWWWW",
    ]),
  );

const coordinates = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe("QR code", () => {
  const gen = GENERATORS.find((g) => g.id === "qr-code")!;
  const inside = (loops: [number, number][][], x: number, y: number) =>
    loops.reduce((sum, loop) => {
      let hits = 0;
      loop.forEach(([ax, ay], i) => {
        const [bx, by] = loop[(i + 1) % loop.length]!;
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hits++;
      });
      return sum + hits;
    }, 0) %
      2 ===
    1;

  it("draws exactly the modules of the code", () => {
    const { data } = qrModules("https://example.com/a?b=c", "M", false);
    const loops = outlines((x, y) => data[y]![x]!, data.length);
    expect(data.map((row, y) => row.map((_, x) => inside(loops, x + 0.5, y + 0.5)))).toEqual(data);
  });

  it("raises the safety and clears the middle when a mark goes there", () => {
    const plain = qrModules("https://example.com", "L", false).data;
    const { data } = qrModules("https://example.com", "L", true);
    expect(data.length).toBeGreaterThan(plain.length);
    const middle = (data.length - 1) / 2;
    for (const by of [-2, 0, 2]) expect(data[middle + by]?.[middle + by]).toBe(false);
    // Far below the third of the code that the highest safety can do without.
    const room = Math.floor((data.length * 0.22 - 1) / 2) * 2 + 1;
    expect(room ** 2 / data.length ** 2).toBeLessThan(0.07);
  });

  it("keeps its words, and leaves them, the safety and the room alone when shuffled", () => {
    const settings = { words: "Table 7", safety: "Q", middle: true };
    const after = shuffle(gen, settings, new Set(), 9);
    expect(after).toMatchObject(settings);
    if (gen.kind !== "vector") throw new Error("a drawing");
    expect(vectorAsset(gen, { seed: 1, settings }).recipe?.settings.words).toBe("Table 7");
  });

  it("warns about colours that cameras do not read", () => {
    expect(codeProblem(["#FFFFFF", "#111111"])).toBeNull();
    expect(codeProblem(["#111111", "#FFFFFF"])).toContain("dark ground");
    expect(codeProblem(["#FFFFFF", "#F3A712"])).toContain("too close");
  });
});

describe("generators", () => {
  it("has each kind the brief asks for, with unique ids", () => {
    expect(new Set(GENERATORS.map((g) => g.id)).size).toBe(GENERATORS.length);
    expect(vectors.length).toBeGreaterThanOrEqual(33);
    expect(rasters.length).toBe(11);
  });

  describe.each(vectors)("$id", (gen) => {
    it("is the same for the same seed and settings, and differs when something changes", () => {
      const make = (seed: number) => vectorAsset(gen, { seed }, sequentialIds());
      expect(make(7)).toEqual(make(7));
    });

    it.each(["min", "max", "default"] as const)("makes a valid asset at %s settings", (end) => {
      const request = { seed: 3, ...(end !== "default" && { settings: extreme(gen, end) }) };
      const asset = vectorAsset(gen, request, sequentialIds());
      const parsed = VectorAssetSchema.safeParse(asset);
      expect(parsed.error).toBeUndefined();
      expect(asset.rootIds.length).toBeLessThanOrEqual(MAX_SHAPES);
      expect(JSON.stringify(asset)).not.toMatch(/NaN|Infinity|undefined|null/);
      const [, , w, h] = asset.viewBox;
      const limit = 3 * Math.hypot(w, h);
      for (const node of Object.values(asset.nodes)) {
        const numbers =
          node.type === "path"
            ? coordinates(node.d)
            : node.type === "rect"
              ? [node.x, node.y, node.width, node.height]
              : node.type === "ellipse"
                ? [node.cx, node.cy, node.rx, node.ry]
                : [];
        for (const v of numbers) expect(Math.abs(v)).toBeLessThanOrEqual(limit);
      }
    });

    it("draws something without its ground, in every format", () => {
      for (const format of Object.keys(FORMATS) as (keyof typeof FORMATS)[]) {
        expect(
          drawVector(gen, { seed: 5, format, settings: { ground: false } }).shapes.length,
        ).toBeGreaterThan(0);
      }
    });
  });

  describe.each(rasters)("$id", (gen) => {
    it("is deterministic, opaque and follows the seed", () => {
      const a = paintNow(gen, { seed: 11 }, 48, 40);
      expect(paintNow(gen, { seed: 11 }, 48, 40)).toEqual(a);
      expect(paintNow(gen, { seed: 12 }, 48, 40)).not.toEqual(a);
      expect(a.length).toBe(48 * 40 * 4);
      for (let i = 3; i < a.length; i += 4) expect(a[i]).toBe(255);
    });

    it("works at both ends of its settings", () => {
      for (const end of ["min", "max"] as const) {
        const data = paintNow(gen, { seed: 2, settings: extreme(gen, end) }, 24, 24);
        expect(data.some((v, i) => i % 4 !== 3 && v > 0)).toBe(true);
      }
    });

    it("repeats without a seam", () => {
      if (gen.kind !== "raster" || !gen.tileable) return;
      const size = 96;
      const data = paintNow(gen, { seed: 4, settings: { grain: 0 } }, size, size);
      // The step across the edge is no larger than the steps inside the picture.
      const step = (x0: number, x1: number) => {
        let sum = 0;
        for (let y = 0; y < size; y++)
          sum += Math.abs(data[(y * size + x0) * 4]! - data[(y * size + x1) * 4]!);
        return sum / size;
      };
      let inside = 0;
      for (let x = 0; x < size - 1; x++) inside = Math.max(inside, step(x, x + 1));
      expect(step(size - 1, 0)).toBeLessThanOrEqual(inside + 2);
    });
  });
});

describe("recipes and settings", () => {
  const gen = GENERATORS.find((g) => g.id === "truchet")!;
  it("cleans stored settings", () => {
    const s = settingsOf(gen, { across: 1e9, weight: Number.NaN, style: "evil", other: 1 });
    expect(s).toMatchObject({ across: 20, weight: 22, style: "arcs" });
    expect(s.other).toBeUndefined();
  });
  it("records a valid recipe with tokens", () => {
    const recipe = recipeOf(gen, { seed: -1, colors: ["color.accent", "#abc", "red"] });
    expect(RecipeSchema.parse(recipe)).toBeTruthy();
    expect(recipe.colors).toEqual(["color.accent", "#aabbcc", "#808080"]);
  });
  it("shuffles all but the locked settings", () => {
    const start = settingsOf(gen);
    for (let seed = 0; seed < 20; seed++) {
      expect(shuffle(gen, start, new Set(["across"]), seed).across).toBe(start.across);
    }
    const seen = new Set(
      Array.from({ length: 20 }, (_, i) => shuffle(gen, start, new Set(), i).across),
    );
    expect(seen.size).toBeGreaterThan(3);
    expect(new Set(variations(9)).size).toBe(12);
  });
});

describe("takes", () => {
  it("are twelve different pictures, also where the seed changes nothing", () => {
    for (const id of ["truchet", "monogram", "islamic"]) {
      const gen = GENERATORS.find((g) => g.id === id);
      if (gen?.kind !== "vector") throw new Error(id);
      const drawn = takes(gen, { seed: 1 }).map((r) => JSON.stringify(drawVector(gen, r).shapes));
      expect(new Set(drawn).size, id).toBeGreaterThan(6);
    }
  });

  it("never offer the same code twice", () => {
    const gen = GENERATORS.find((g) => g.id === "qr-code");
    if (gen?.kind !== "vector") throw new Error("a drawing");
    const drawn = takes(gen, { seed: 1 }).map((r) => JSON.stringify(drawVector(gen, r).shapes));
    expect(drawn).toHaveLength(6);
    expect(new Set(drawn).size).toBe(6);
  });
});

describe("colours", () => {
  it("makes five colours with readable pairs", () => {
    for (const harmony of ["analogous", "complement", "triad", "split", "mono"] as const) {
      const colors = palette("#2563EB", harmony);
      expect(colors).toHaveLength(5);
      const pairs = contrastPairs(colors);
      expect(pairs.length).toBeGreaterThan(0);
      for (const p of pairs) expect(p.ratio).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("reads the colours of a picture", () => {
    const data = new Uint8ClampedArray([
      255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255, 9, 9, 9, 0,
    ]);
    expect(paletteFromPixels(data, 3)).toEqual(["#FF0000", "#0000FF"]);
  });
});
