/** The parts that decide how a chart reads, measured against the usual simple way. */
import { expect, it } from "vitest";
import { overlap, placeLabels, spread } from "../src/labels.ts";
import { scaleOf } from "../src/numbers.ts";
import { suggestChart } from "../src/suggest.ts";
import { readCsv, tableOf } from "../src/table.ts";

/** Repeatable numbers from 0 to 1. */
const chance = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const report = (line: string) => process.stdout.write(`measured: ${line}\n`);

/** Heckbert's "nice numbers", the version in most libraries. */
function simpleScale(low: number, high: number, count: number) {
  const nice = (v: number, near: boolean) => {
    const power = 10 ** Math.floor(Math.log10(v));
    const f = v / power;
    const steps = near ? [1.5, 3, 7] : [1, 2, 5];
    return power * (f <= steps[0]! ? 1 : f <= steps[1]! ? 2 : f <= steps[2]! ? 5 : 10);
  };
  const step = nice(nice(high - low, false) / (count - 1), true);
  const [min, max] = [Math.floor(low / step) * step, Math.ceil(high / step) * step];
  return { min, max, steps: Math.round((max - min) / step) };
}

it("axes: more of the height for the data, and the number of steps asked for", () => {
  const next = chance(7);
  const sum = { fill: 0, off: 0, simpleFill: 0, simpleOff: 0 };
  const runs = 2000;
  for (let i = 0; i < runs; i++) {
    const high = 10 ** (next() * 8 - 3);
    const low = i % 2 ? 0 : high * (next() * 1.6 - 0.8);
    const s = scaleOf(low, high, {}, 5);
    expect(s.min).toBeLessThanOrEqual(low + (high - low) * 1e-6);
    expect(s.max).toBeGreaterThanOrEqual(high - (high - low) * 1e-6);
    expect(s.ticks.length).toBeGreaterThanOrEqual(3);
    const simple = simpleScale(low, high, 6);
    sum.fill += (high - low) / (s.max - s.min) / runs;
    sum.off += Math.abs(s.ticks.length - 6) / runs;
    sum.simpleFill += (high - low) / (simple.max - simple.min) / runs;
    sum.simpleOff += Math.abs(simple.steps + 1 - 6) / runs;
  }
  report(
    `axis filled ${(sum.fill * 100).toFixed(1)}% (simple ${(sum.simpleFill * 100).toFixed(1)}%), steps off by ${sum.off.toFixed(2)} (simple ${sum.simpleOff.toFixed(2)})`,
  );
  expect(sum.fill).toBeGreaterThan(sum.simpleFill);
  expect(sum.off).toBeLessThan(sum.simpleOff);
});

it("names beside lines move as little as possible", () => {
  const next = chance(3);
  let [exact, simple] = [0, 0];
  for (let run = 0; run < 300; run++) {
    const wanted = Array.from({ length: 8 }, () => 20 + next() * 160).sort((a, b) => a - b);
    const got = spread(wanted, 16, 0, 200);
    got.forEach((v, i) => {
      expect(v).toBeGreaterThanOrEqual(-1e-9);
      expect(v).toBeLessThanOrEqual(200 + 1e-9);
      if (i) expect(v - (got[i - 1] as number)).toBeGreaterThanOrEqual(16 - 1e-9);
      exact += (v - (wanted[i] as number)) ** 2;
    });
    // Push down, then back up from the floor.
    const pushed = [...wanted];
    for (let i = 1; i < 8; i++) pushed[i] = Math.max(pushed[i]!, pushed[i - 1]! + 16);
    let floor = 200;
    for (let i = 7; i >= 0; i--) {
      pushed[i] = Math.min(pushed[i]!, floor);
      floor = pushed[i]! - 16;
    }
    pushed.forEach((v, i) => {
      simple += (v - (wanted[i] as number)) ** 2;
    });
  }
  const mean = (v: number) => Math.sqrt(v / 2400).toFixed(1);
  report(`names moved ${mean(exact)} px on average (pushed down: ${mean(simple)} px)`);
  expect(exact).toBeLessThan(simple * 0.7);
});

it("numbers at crowded points: more of them fit, none overlap", () => {
  const next = chance(11);
  let [placed, first, greedy, total] = [0, 0, 0, 0];
  for (let run = 0; run < 20; run++) {
    const points = Array.from({ length: 150 }, () => [next() * 600, next() * 340] as const);
    const options = points.map(([x, y]) =>
      [
        [-15, -18],
        [-15, 6],
        [6, -6],
        [-36, -6],
      ].map(([dx, dy]) => ({ x: x + dx!, y: y + dy!, w: 30, h: 12 })),
    );
    const got = placeLabels(options).filter((b) => b !== null);
    for (const [i, a] of got.entries()) {
      for (const b of got.slice(i + 1)) expect(overlap(a, b)).toBe(false);
    }
    const simply = (places: number) => {
      const kept: (typeof got)[number][] = [];
      for (const list of options) {
        const free = list.slice(0, places).find((b) => !kept.some((k) => overlap(b, k)));
        if (free) kept.push(free);
      }
      return kept.length;
    };
    placed += got.length;
    first += simply(1);
    greedy += simply(4);
    total += 150;
  }
  const share = (v: number) => `${((v / total) * 100).toFixed(0)}%`;
  report(
    `labels placed ${share(placed)} (one place each: ${share(first)}, first free: ${share(greedy)})`,
  );
  expect(placed).toBeGreaterThan(greedy);
  expect(greedy).toBeGreaterThan(first);
});

it("labels keep off markers, and off lines where they can", () => {
  const at = (x: number, y: number) => ({ x, y, w: 10, h: 10 });
  expect(placeLabels([[at(0, 0), at(20, 0)]], [at(5, 5)])).toEqual([at(20, 0)]);
  expect(placeLabels([[at(0, 0), at(20, 0)]], [], [[-5, 5, 15, 5]])).toEqual([at(20, 0)]);
  expect(placeLabels([[at(0, 0)]], [], [[-5, 5, 15, 5]])).toEqual([at(0, 0)]);
  expect(placeLabels([[at(0, 0)]], [at(5, 5)])).toEqual([null]);
  // The second has only the place the first would take.
  expect(placeLabels([[at(0, 0), at(20, 0)], [at(0, 0)]])).toEqual([at(20, 0), at(0, 0)]);
});

it("the chart that fits a table", () => {
  const fit = (csv: string) => suggestChart(tableOf(readCsv(csv))!.table).set;
  expect(fit("Year,A\n2019,1\n2020,4\n2021,2\n2022,5\n2023,3")).toMatchObject({ type: "line" });
  expect(fit("Month,A,B\nJan,1,2\nFeb,2,3\nMar,1,2\nApr,2,3\nMay,4,3").legend).toBe("beside");
  expect(fit("Kind,Share\nTea,55\nCoffee,30\nWater,15")).toMatchObject({ type: "donut" });
  expect(fit("Kind,Sold\nTea,550\nCoffee,30\nWater,15")).toMatchObject({
    type: "bar",
    horizontal: false,
  });
  expect(fit("Height,Weight\n1.71,70\n1.62,58\n1.93,91\n1.55,49")).toMatchObject({
    type: "scatter",
  });
  expect(fit("Country,Yes,No\nPeru,40,60\nChad,70,30")).toMatchObject({
    type: "stacked-bar",
    share: true,
  });
  const long = `Name,v\n${Array.from({ length: 12 }, (_, i) => `Department number ${i},${i}`).join("\n")}`;
  expect(fit(long)).toMatchObject({ type: "bar", horizontal: true });
  expect(fit("a,b")).toMatchObject({ type: "bar" });
});
