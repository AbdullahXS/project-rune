import { describe, expect, it } from "vitest";
import {
  BRUSHES,
  type Brush,
  BrushSchema,
  blank,
  Editor,
  picture,
  pixelLayer,
  readRect,
  type Surface,
} from "../src/index.ts";
import { Path } from "../src/paint/brush.ts";
import { drawn, layerOf, mulberry, one, pictureOf } from "./helpers.ts";

const hard: Brush = { ...(BRUSHES[1] as Brush), size: 40, smoothing: 0, pressureSize: false };
const soft: Brush = { ...(BRUSHES[0] as Brush), size: 40, smoothing: 0, pressureSize: false };
const s = (x: number, y: number, pressure = 1) => ({ x, y, pressure, tiltX: 0, tiltY: 0 });
const at = (e: Editor, x: number, y: number) => [...e.render(one(x, y), 0)];
const red = { kind: "paint", color: [1, 0, 0] } as const;
const white = () => new Editor(pictureOf(600, 400, () => [255, 255, 255]));
const draw = (
  e: Editor,
  brush: Brush,
  tool: Parameters<Editor["strokeStart"]>[1],
  path = [s(100, 100), s(300, 100)],
  o = {},
) => {
  e.strokeStart(brush, tool, { label: "Brush", ...o });
  for (const p of path) e.strokeMove([p]);
  e.strokeEnd();
};

describe("dabs", () => {
  it("lie at even distances whatever the pointer's steps", () => {
    const along = (steps: number) => {
      const path = new Path({ ...hard, spacing: 0.25 });
      const dabs = [];
      for (let i = 0; i <= steps; i++) dabs.push(...path.add(s((i / steps) * 400, 50)));
      dabs.push(...path.finish());
      return dabs.map((d) => d.x);
    };
    for (const n of [4, 37]) {
      const x = along(n);
      expect(x).toHaveLength(41);
      expect(x.slice(1).every((v, i) => Math.abs(v - (x[i] as number) - 10) < 0.01)).toBe(true);
    }
  });
  it("follow pressure and tilt", () => {
    const [light] = new Path({ ...hard, pressureSize: true }).add(s(0, 0, 0.5));
    expect(light?.radius).toBeCloseTo(10);
    const [leaning] = new Path({ ...hard, tilt: true }).add({ ...s(0, 0), tiltX: 0, tiltY: 60 });
    expect(leaning?.angle).toBeCloseTo(90);
    expect(leaning?.roundness).toBeLessThan(0.4);
  });
});

describe("brush", () => {
  it("paints a stroke of its size with clean edges", () => {
    const e = white();
    draw(e, hard, red);
    expect(at(e, 200, 100)).toEqual([255, 0, 0, 255]);
    expect(at(e, 200, 82)).toEqual([255, 0, 0, 255]);
    expect(at(e, 200, 78)).toEqual([255, 255, 255, 255]);
    expect(at(e, 330, 100)).toEqual([255, 255, 255, 255]);
    e.undo();
    expect(at(e, 200, 100)).toEqual([255, 255, 255, 255]);
    e.redo();
    expect(at(e, 200, 100)).toEqual([255, 0, 0, 255]);
  });
  it("opacity is the limit of a stroke, flow builds up to it", () => {
    const e = white();
    draw(e, { ...hard, opacity: 0.5 }, red, [s(100, 100), s(300, 100), s(100, 100)]);
    expect(at(e, 200, 100)).toEqual([255, 128, 128, 255]);
    const f = white();
    draw(f, { ...hard, flow: 0.1, spacing: 1 }, red, [s(100, 100)]);
    expect(Math.abs((at(f, 100, 100)[1] as number) - 229.5)).toBeLessThan(1);
  });
  it("respects the selection, blend mode and locked transparency", () => {
    const e = white();
    e.selectShape("rectangle", { x: 0, y: 0, width: 200, height: 400 }, { how: "replace" });
    draw(e, hard, red);
    expect(at(e, 199, 100)[1]).toBe(0);
    expect(at(e, 200, 100)[1]).toBe(255);
    const g = new Editor(pictureOf(600, 400, () => [100, 200, 50]));
    draw(g, { ...hard, blend: "multiply" }, red);
    expect(at(g, 200, 100)).toEqual([100, 0, 0, 255]);
    const l = new Editor(
      picture(600, 400, [layerOf(600, 400, (x) => (x < 200 ? [0, 0, 0] : [0, 0, 0, 0]))]),
    );
    draw(l, hard, red, undefined, { lockAlpha: true });
    expect(at(l, 150, 100)).toEqual([255, 0, 0, 255]);
    expect(at(l, 250, 100)[3]).toBe(0);
  });
  it("erases, and paints on a mask", () => {
    const e = white();
    draw(e, hard, { kind: "erase" });
    expect(at(e, 200, 100)[3]).toBe(0);
    const m = white();
    m.addMask("show");
    draw(m, hard, { kind: "paint", color: [0, 0, 0] });
    expect(at(m, 200, 100)[3]).toBe(0);
    draw(m, hard, { kind: "paint", color: [1, 1, 1] });
    expect(at(m, 200, 100)[3]).toBe(255);
  });
  it("there are thirty presets with names of their own", () => {
    expect(BRUSHES.length).toBeGreaterThanOrEqual(30);
    expect(new Set(BRUSHES.map((b) => b.name)).size).toBe(BRUSHES.length);
    for (const b of BRUSHES) expect(BrushSchema.safeParse(b).error, b.name).toBeUndefined();
  });
  it("every preset leaves a mark", () => {
    for (const b of BRUSHES) {
      // What only lightens shows on black alone.
      const light = b.blend === "screen";
      const e = light ? new Editor(pictureOf(600, 400, () => [0, 0, 0])) : white();
      const color = light ? ([1, 1, 1] as const) : ([0, 0, 0] as const);
      draw(e, { ...b, size: Math.max(b.size, 12) }, { kind: "paint", color });
      const px = readRect((e.layer as { surface: Surface }).surface, {
        x: 60,
        y: 60,
        width: 280,
        height: 80,
      });
      expect(
        px.some((v, i) => i % 4 === 0 && (light ? v > 20 : v < 235)),
        b.name,
      ).toBe(true);
    }
  });
  it("scatter spreads the dabs, the same for the same seed", () => {
    const b = { ...(BRUSHES[7] as Brush), smoothing: 0 };
    const [x, y] = [white(), white()];
    for (const e of [x, y]) draw(e, b, red, undefined, { seed: 5 });
    const all = { x: 0, y: 0, width: 600, height: 400 };
    expect(x.render(all, 0)).toEqual(y.render(all, 0));
  });
  it("gives up without a trace", () => {
    const e = white();
    e.strokeStart(hard, red, { label: "Brush" });
    e.strokeMove([s(100, 100), s(200, 100)]);
    expect(at(e, 100, 100)[1]).toBe(0);
    e.strokeCancel();
    expect(at(e, 100, 100)[1]).toBe(255);
    expect(e.history.labels).toEqual(["Open"]);
  });
});

describe("other tools", () => {
  it("dodge lightens, burn darkens, in their range", () => {
    const start = () =>
      new Editor(pictureOf(600, 400, (_, y) => (y < 100 ? [60, 60, 60] : [200, 200, 200])));
    const e = start();
    draw(e, hard, { kind: "dodge", range: "midtones", exposure: 0.5 });
    expect(at(e, 200, 95)[0]).toBeGreaterThan(65);
    const b = start();
    draw(b, hard, { kind: "burn", range: "highlights", exposure: 0.5 });
    expect(at(b, 200, 110)[0]).toBeLessThan(175);
    expect(at(b, 200, 95)[0]).toBeGreaterThan(55);
  });
  it("smudge drags colour along", () => {
    const e = new Editor(pictureOf(600, 400, (x) => (x < 200 ? [0, 0, 0] : [255, 255, 255])));
    draw(e, soft, { kind: "smudge", strength: 0.9 }, [s(170, 100), s(260, 100)]);
    expect(at(e, 212, 100)[0]).toBeLessThan(200);
    expect(at(e, 212, 200)[0]).toBe(255);
  });
  it("clone copies from its source", () => {
    const e = new Editor(pictureOf(600, 400, (x, y) => [x % 256, y % 256, 0]));
    draw(e, hard, { kind: "clone", dx: 50, dy: 120 });
    expect(at(e, 200, 100)).toEqual([250, 220, 0, 255]);
  });
  it("healing keeps the texture and takes the tone of the place", () => {
    const next = mulberry(2);
    const grain = Array.from({ length: 600 * 400 }, () => (next() - 0.5) * 30);
    const e = new Editor(
      pictureOf(600, 400, (x, y) => {
        const spot = Math.hypot(x - 150, y - 100) < 8;
        const v = (y < 200 ? 170 : 90) + (grain[y * 600 + x] as number);
        return spot ? [20, 20, 20] : [v, v, v];
      }),
    );
    draw(e, hard, { kind: "heal", dx: 100, dy: 200 }, [s(150, 100)]);
    let sum = 0;
    let square = 0;
    const px = e.render({ x: 143, y: 93, width: 14, height: 14 }, 0);
    for (let i = 0; i < px.length; i += 4) sum += px[i] as number;
    const mean = sum / (px.length / 4);
    for (let i = 0; i < px.length; i += 4) square += ((px[i] as number) - mean) ** 2;
    expect(Math.abs(mean - 170)).toBeLessThan(8);
    expect(Math.sqrt(square / (px.length / 4))).toBeGreaterThan(5);
  });
  it("spot healing and content fill continue a pattern", () => {
    const stripes = (x: number, y: number) =>
      Math.floor((x + y) / 12) % 2 ? [200, 180, 150] : [110, 90, 70];
    const start = () =>
      pictureOf(300, 240, (x, y) =>
        Math.hypot(x - 150, y - 120) < 14 ? [255, 0, 255] : stripes(x, y),
      );
    const wrong = (e: Editor, r: number) => {
      let off = 0;
      let n = 0;
      for (let y = 120 - r; y < 120 + r; y++) {
        for (let x = 150 - r; x < 150 + r; x++) {
          if (Math.hypot(x - 150, y - 120) >= r) continue;
          n++;
          const c = at(e, x, y);
          const w = stripes(x, y);
          if (
            Math.abs((c[0] as number) - (w[0] as number)) > 45 ||
            Math.abs((c[1] as number) - (w[1] as number)) > 45
          )
            off++;
        }
      }
      return off / n;
    };
    const spot = new Editor(start());
    draw(spot, hard, { kind: "spot" }, [s(150, 120)]);
    expect(wrong(spot, 13)).toBeLessThan(0.12);
    const fill = new Editor(start());
    fill.selectShape("ellipse", { x: 132, y: 102, width: 36, height: 36 }, { how: "replace" });
    fill.contentFill();
    expect(wrong(fill, 13)).toBeLessThan(0.12);
    expect(at(fill, 100, 100)).toEqual([...(stripes(100, 100) as number[]), 255]);
  });
  it("red eye turns a red pupil dark and leaves skin", () => {
    const e = new Editor(
      pictureOf(100, 100, (x, y) =>
        Math.hypot(x - 50, y - 50) < 10 ? [220, 40, 50] : [210, 160, 140],
      ),
    );
    e.redEye({ x: 50, y: 50 }, 20, 0.5);
    expect(Math.max(...at(e, 50, 50).slice(0, 3))).toBeLessThan(60);
    expect(at(e, 50, 35)).toEqual([210, 160, 140, 255]);
  });
});

describe("filling", () => {
  it("one colour, only where selected", () => {
    const e = white();
    e.selectShape("rectangle", { x: 0, y: 0, width: 50, height: 50 }, { how: "replace" });
    e.fill("#00ff00", { opacity: 0.5 });
    expect(at(e, 10, 10)).toEqual([128, 255, 128, 255]);
    expect(at(e, 60, 10)).toEqual([255, 255, 255, 255]);
    e.clear();
    expect(at(e, 10, 10)[3]).toBe(0);
  });
  it("gradients: linear, radial, angle, reflected", () => {
    const stops = [
      { at: 0, color: "#000000", alpha: 1 },
      { at: 1, color: "#ffffff", alpha: 1 },
    ];
    const v = (shape: "linear" | "radial" | "angle" | "reflected", x: number, y: number) => {
      const e = white();
      e.gradient(shape, { x: 200, y: 200 }, { x: 300, y: 200 }, stops);
      return at(e, x, y)[0] as number;
    };
    expect(Math.abs(v("linear", 250, 10) - 128)).toBeLessThan(3);
    expect(v("linear", 100, 10)).toBe(0);
    expect(Math.abs(v("reflected", 150, 10) - 127)).toBeLessThan(3);
    expect(Math.abs(v("radial", 200, 250) - 128)).toBeLessThan(3);
    expect(Math.abs(v("angle", 200, 300) - 64)).toBeLessThan(3);
  });
  it("bucket fills what is alike and joined", () => {
    const e = new Editor(pictureOf(300, 300, (x) => (x === 150 ? [0, 0, 0] : [250, 250, 250])));
    e.bucket({ x: 10, y: 10 }, "#0000ff", { tolerance: 10, contiguous: true, all: true });
    expect(at(e, 100, 100)).toEqual([0, 0, 255, 255]);
    expect(at(e, 200, 100)).toEqual([250, 250, 250, 255]);
  });
  it("tools say why they cannot work", () => {
    const e = new Editor(picture(50, 50, [pixelLayer("Empty", blank(4))]));
    e.setLayer(e.active, { visible: false }, "Hide");
    expect(() => e.fill("#ff0000")).toThrow(/hidden/);
    expect(() => e.contentFill()).toThrow(/Select/);
  });
});
void drawn;
