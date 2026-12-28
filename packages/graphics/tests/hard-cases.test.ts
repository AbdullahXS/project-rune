/** Numbers for the cases that usually break: tight bends, common edges and nearly touching curves. */
import type { VectorAsset, VectorNode } from "@rune/document";
import { describe, expect, it } from "vitest";
import { brushParts, flattenPath, frameAt, type Point, parsePath } from "../src/index.ts";
import { regionsOf } from "../src/regions.ts";
import { varyingOutline } from "../src/varying-stroke.ts";

const winding = (loops: Point[][], p: Point) => {
  let n = 0;
  for (const loop of loops) {
    loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length] as Point;
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
        n += b.y > a.y ? 1 : -1;
      }
    });
  }
  return n;
};
const toLoops = (points: Point[], p: Point) =>
  Math.min(
    ...points.slice(1).map((b, i) => {
      const a = points[i] as Point;
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const l = dx * dx + dy * dy;
      const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
      return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
    }),
  );

// Many points are compared; slow computers may take their time.
describe("hard cases", { timeout: 60_000 }, () => {
  it("an even round line is painted exactly within half its width, also in tight bends", () => {
    const cases: [string, string, number][] = [
      ["gentle", "M10 60C40 0 80 100 110 40", 20],
      ["tight", "M20 90C60 -40 60 -40 100 90", 40],
      ["cusp", "M20 90C120 10 0 10 100 90", 24],
      ["loop", "M20 90C160 -20 -40 -20 100 90", 16],
      ["hairpin", "M20 60C100 60 100 62 20 62", 20],
      ["nearly straight", "M10 50C40 50.001 80 49.999 110 50", 10],
      ["handle on its point", "M10 50C10 50 60 0 110 50", 20],
    ];
    const report = cases.map(([name, d, width]) => {
      const line = flattenPath(parsePath(d), 256)[0]!.points;
      const loops = flattenPath(
        varyingOutline(parsePath(d), { width, cap: "round", join: "round" }),
        24,
      ).map((l) => l.points);
      let worst = 0;
      for (let y = -30; y <= 130; y += 1.37) {
        for (let x = -20; x <= 140; x += 1.37) {
          const off = toLoops(line, { x, y }) - width / 2;
          if (off < 0 !== (winding(loops, { x, y }) !== 0)) worst = Math.max(worst, Math.abs(off));
        }
      }
      return { name, share: worst / width };
    });
    console.info(report.map((r) => `${r.name}: ${(r.share * 100).toFixed(2)}%`).join("\n"));
    for (const { name, share } of report) expect(share, name).toBeLessThan(0.01);
  });

  it("bends a motif along a curve without straying from it", () => {
    const cases: [string, string, number][] = [
      ["gentle", "M10 60C40 0 80 100 110 40", 20],
      ["round turn", "M20 90C20 0 100 0 100 90", 30],
      ["circle", "M10 50A40 40 0 1 1 90 50A40 40 0 1 1 10 50Z", 20],
      ["long and wavy", "M0 50C60 -60 60 160 120 50C180 -60 180 160 240 50", 10],
    ];
    const report = cases.map(([name, d, width]) => {
      const brushed = brushParts({
        id: "v_x",
        type: "path",
        d,
        stroke: "#000000",
        strokeWidth: width,
        brush: {
          kind: "art",
          motif: {
            width: 40,
            height: 10,
            parts: [{ d: "M0 0L40 0L40 10L0 10Z", fill: "#000000" }],
          },
        },
      })!;
      const drawn = flattenPath(parsePath(brushed[0]!.d), 12)[0]!.points;
      const line = flattenPath(parsePath(d), 512)[0]!.points;
      const worst = (points: Point[]) =>
        Math.max(...points.map((p) => Math.max(0, toLoops(line, p) - width / 2)));
      // The common way moves the corners and handles of the motif and trusts the curve between.
      const at = (share: number, side: number) => {
        const f = frameAt(parsePath(d), share)!;
        return { x: f.point.x + f.normal.x * side, y: f.point.y + f.normal.y * side };
      };
      const simple = [0, 1 / 3, 2 / 3, 1].map((k) => at(k, width / 2));
      const [a, b, c, e] = simple as [Point, Point, Point, Point];
      const plain = flattenPath(
        parsePath(`M${a.x} ${a.y}C${b.x} ${b.y} ${c.x} ${c.y} ${e.x} ${e.y}`),
        64,
      )[0]!.points;
      const off = plain.map((p) => Math.abs(toLoops(line, p) - width / 2));
      return { name, ours: worst(drawn) / width, simple: Math.max(...off) / width };
    });
    console.info(
      report
        .map((r) => `${r.name}: ${(r.ours * 100).toFixed(2)}% / ${(r.simple * 100).toFixed(0)}%`)
        .join("\n"),
    );
    for (const { name, ours, simple } of report) {
      expect(ours, name).toBeLessThan(0.01);
      expect(simple, name).toBeGreaterThan(ours * 10);
    }
  });

  it("finds the areas of common edges and nearly touching curves, without slivers or losses", () => {
    const box = (x: number, y: number, w = 40, h = 40) => ({
      type: "rect",
      x,
      y,
      width: w,
      height: h,
    });
    const disc = (cx: number, cy: number, r = 20) => ({ type: "ellipse", cx, cy, rx: r, ry: r });
    const cases: [string, object[], number][] = [
      ["same shape twice", [box(0, 0), box(0, 0)], 1],
      ["same circle twice", [disc(20, 20), disc(20, 20)], 1],
      ["common side", [box(0, 0), box(40, 0)], 2],
      ["common side, a hair off", [box(0, 0), box(40.000001, 0)], 2],
      ["a hair of overlap", [box(0, 0), box(39.999999, 0)], 2],
      ["part of a side", [box(0, 0), box(40, 10, 20, 10)], 2],
      ["touching circles", [disc(20, 20), disc(60, 20)], 2],
      ["circle in a box", [box(0, 0), disc(20, 20)], 5],
      ["circles a hair apart", [disc(20, 20), disc(20.00001, 20)], 1],
      ["circle inside, touching", [disc(20, 20), disc(10, 20, 10)], 2],
      ["corner on corner", [box(0, 0), box(40, 40)], 2],
      ["turned on its corner", [box(0, 0), { type: "path", d: "M20 0L40 20L20 40L0 20Z" }], 5],
      [
        "seven around one",
        Array.from({ length: 8 }, (_, i) =>
          disc(50 + 30 * Math.cos((i * Math.PI) / 4), 50 + 30 * Math.sin((i * Math.PI) / 4)),
        ),
        -1,
      ],
    ];
    const report = cases.map(([name, shapes, count]) => {
      const nodes = shapes.map((s, i) => ({ id: `v_s${i}`, fill: "#000000", ...s }) as VectorNode);
      const asset = {
        id: "a_x",
        kind: "vector",
        name: "x",
        viewBox: [0, 0, 100, 100],
        nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
        rootIds: nodes.map((n) => n.id),
        origin: "drawn",
      } as VectorAsset;
      const result = regionsOf(asset, asset.rootIds);
      const regions = result.ok ? result.regions : [];
      const loops = regions.map((r) => flattenPath(parsePath(r.d), 48).map((l) => l.points));
      const inside = (
        n: Record<"type" | "x" | "y" | "width" | "height" | "cx" | "cy" | "rx", never>,
        x: number,
        y: number,
      ) => {
        if (n.type === "rect") return x > n.x && x < n.x + n.width && y > n.y && y < n.y + n.height;
        if (n.type === "ellipse") return Math.hypot(x - n.cx, y - n.cy) < n.rx;
        return Math.abs(x - 20) + Math.abs(y - 20) < 20;
      };
      let [wrong, all] = [0, 0];
      for (let y = 0.313; y < 100; y += 0.97) {
        for (let x = 0.417; x < 100; x += 0.97) {
          const there = nodes.filter((n) => inside(n as never, x, y)).map((n) => n.id);
          const hits = regions.filter((_, i) => winding(loops[i]!, { x, y }) % 2 !== 0);
          if (there.length) all++;
          const same = hits.length === (there.length || hits[0]?.members.length === 0 ? 1 : 0);
          if (!same) wrong++;
          else if (there.length && hits[0]!.members.join() !== there.join()) wrong++;
        }
      }
      return { name, count, found: regions.length, wrong: wrong / all };
    });
    console.info(
      report
        .map((r) => `${r.name}: ${r.found}/${r.count}, ${(r.wrong * 100).toFixed(2)}%`)
        .join("\n"),
    );
    for (const { name, count, found, wrong } of report) {
      if (count >= 0) expect(found, name).toBe(count);
      expect(wrong, name).toBeLessThan(0.005);
    }
  });
});
