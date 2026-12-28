import { describe, expect, it } from "vitest";
import type { RuneNode } from "../src/index.ts";
import { assign, matchTrees } from "../src/match-parts.ts";

/** The same numbers on every run. */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = ["Title", "Subtitle", "Price", "Label", "Hint", "Badge text", "Author", "Date"];
const WORDS = [
  "Buy now",
  "Learn more",
  "From 20 a month",
  "New",
  "By Sam Lee",
  "12 March",
  "Details",
  "Free returns",
];
type Row = { truth: number; type: string; name?: string; text: string };

const nodes = (prefix: string, rows: Row[]): RuneNode[] =>
  [
    {
      id: `${prefix}root`,
      type: "frame",
      parentId: null,
      children: [],
      props: {},
      style: { base: {} },
    },
    ...rows.map((r, i) => ({
      id: `${prefix}${i}`,
      type: r.type,
      parentId: `${prefix}root`,
      ...(r.name && { name: r.name }),
      children: [],
      props: { text: r.text },
      style: { base: {} },
    })),
  ] as unknown as RuneNode[];

/** Two drawings of one card, as people make them: reordered, partly unnamed, renamed, reworded. */
function pair(next: () => number): [Row[], Row[]] {
  const a: Row[] = NAMES.map((name, truth) => ({
    truth,
    type: truth === 0 ? "heading" : "text",
    ...(next() > 0.5 && { name }),
    text: WORDS[truth] as string,
  }));
  const b = a.flatMap((r): Row[] => {
    if (next() < 0.12) return [];
    const row: Row = { ...r };
    if (next() < 0.25) delete row.name;
    else if (row.name && next() < 0.3) row.name = `${row.name} large`;
    if (next() < 0.25) row.text = `${row.text} today`;
    if (next() < 0.1) row.type = row.type === "text" ? "heading" : "text";
    return next() < 0.12 ? [{ truth: -1, type: "text", text: "Extra" }, row] : [row];
  });
  for (let i = 0; i < 3; i++) {
    const [x, y] = [Math.floor(next() * b.length), Math.floor(next() * b.length)];
    [b[x], b[y]] = [b[y] as Row, b[x] as Row];
  }
  return [a, b];
}

/** The usual way: the same type and name, counted in order. */
function byKey(a: RuneNode[], b: RuneNode[]): Map<string, string> {
  const keys = (list: RuneNode[]) => {
    const seen = new Map<string, number>();
    return list.map((n) => {
      const key = `${n.type}:${n.name ?? ""}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
      return [`${key}:${seen.get(key)}`, n.id] as const;
    });
  };
  const twins = new Map(keys(b));
  return new Map(
    keys(a).flatMap(([k, id]) => (twins.has(k) ? [[id, twins.get(k) as string]] : [])),
  );
}

describe("matching parts", () => {
  it("finds the best total, as trying every order does", () => {
    const next = random(7);
    const orders = (n: number[]): number[][] =>
      n.length < 2 ? [n] : n.flatMap((x, i) => orders(n.toSpliced(i, 1)).map((o) => [x, ...o]));
    const all = orders([0, 1, 2, 3, 4, 5]);
    for (let run = 0; run < 50; run++) {
      const table = Array.from({ length: 5 }, () =>
        Array.from({ length: 6 }, () => next() * 9 - 3),
      );
      const sum = (o: number[]) =>
        table.reduce((t, row, i) => t + (row[o[i] as number] as number), 0);
      expect(sum(assign(table))).toBeCloseTo(Math.max(...all.map(sum)), 9);
    }
  });

  it("keeps far more changes on the right part than type, name and order do", () => {
    const next = random(42);
    const total = { parts: 0, ours: 0, wrong: 0, simple: 0, simpleWrong: 0 };
    for (let run = 0; run < 300; run++) {
      const [from, to] = pair(next);
      const [a, b] = [nodes("a", from), nodes("b", to)];
      const found = matchTrees(a, b, new Map([["aroot", "broot"]]), 1);
      const simple = byKey(a, b);
      const back = matchTrees(b, a, new Map([["broot", "aroot"]]), 1);
      from.forEach((row, i) => {
        const truth = to.findIndex((r) => r.truth === row.truth);
        const want = truth < 0 ? undefined : `b${truth}`;
        if (want) total.parts++;
        const got = found.get(`a${i}`);
        // There and back again leads to the same part.
        if (got) expect(back.get(got)).toBe(`a${i}`);
        if (want && got === want) total.ours++;
        else if (got) total.wrong++;
        if (want && simple.get(`a${i}`) === want) total.simple++;
        else if (simple.has(`a${i}`)) total.simpleWrong++;
      });
    }
    const share = (n: number) => Math.round((1000 * n) / total.parts) / 10;
    console.log(
      `right: ${share(total.ours)}% (simple ${share(total.simple)}%), wrong: ${share(total.wrong)}% (simple ${share(total.simpleWrong)}%)`,
    );
    expect(share(total.ours)).toBeGreaterThan(90);
    expect(share(total.ours)).toBeGreaterThan(share(total.simple) + 20);
    expect(total.wrong).toBeLessThan(total.simpleWrong / 2);
  });

  it("does not take a new part for one that was removed", () => {
    const a = nodes("a", [{ truth: 0, type: "text", name: "Note", text: "Ships today" }]);
    const b = nodes("b", [{ truth: 1, type: "text", name: "Price", text: "20" }]);
    expect(matchTrees(a, b, new Map([["aroot", "broot"]]), 3).has("a0")).toBe(false);
  });
});
