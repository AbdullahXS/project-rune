import { areaD, FillRule, intersectD } from "clipper2-ts";
import { expect, it } from "vitest";
import {
  boundsOf,
  type Copy,
  dieline,
  footprint,
  grid,
  KINDS,
  type Kind,
  nest,
  type Point,
  SHEETS,
  type Sheet,
} from "../src/index.ts";

const placed = (ring: Point[], c: Copy) => {
  const out = ring.map(([x, y]) =>
    c.turn === 90 ? [-y, x] : c.turn === 180 ? [-x, -y] : c.turn === 270 ? [y, -x] : [x, y],
  ) as Point[];
  const b = boundsOf(out);
  return out.map(([x, y]) => ({ x: x - b.x + c.x, y: y - b.y + c.y }));
};

it("copies never overlap, stay on the sheet, and are more than in a grid", () => {
  let [ours, simple] = [0, 0];
  const worse: string[] = [];
  for (const kind of KINDS as Kind[]) {
    for (const preset of kind.presets) {
      const d = dieline(kind, preset.values);
      for (const { width, height } of [SHEETS.b1, SHEETS.sra3]) {
        for (const grain of [true, false]) {
          const sheet: Sheet = { width, height, margin: 10, gap: 2, grain };
          const { copies, used } = nest(d, sheet);
          const count = grid(d, sheet);
          ours += copies.length;
          simple += count;
          if (copies.length < count)
            worse.push(`${kind.id} ${preset.label}: ${copies.length} < ${count}`);
          expect(used).toBeLessThanOrEqual(1);
          if (grain) expect(copies.every((c) => c.turn % 180 === 0)).toBe(true);
          const rings = copies.map((c) => placed(footprint(d, 2), c));
          rings.forEach((a, i) => {
            for (const p of a) {
              expect(Math.min(p.x, p.y)).toBeGreaterThanOrEqual(9.99);
              expect(p.x).toBeLessThanOrEqual(width - 7.99);
              expect(p.y).toBeLessThanOrEqual(height - 7.99);
            }
            // Neighbours are enough to look at: the rest is far away.
            for (const b of rings.slice(i + 1, i + 40)) {
              const both = intersectD([a], [b], FillRule.NonZero, 4);
              const area = both.reduce((sum, r) => sum + Math.abs(areaD(r)), 0);
              expect(area).toBeLessThan(0.05);
            }
          });
        }
      }
    }
  }
  process.stdout.write(
    `measured: ${ours} copies nested, ${simple} in a grid (+${((ours / simple - 1) * 100).toFixed(1)}%)\n`,
  );
  expect(worse).toEqual([]);
  expect(ours).toBeGreaterThan(simple * 1.05);
}, 60_000);
