import { writeFileSync } from "node:fs";
import { type RuneDocument, type RuneNode, sequentialIds } from "@rune/document";
import { catalogFor } from "@rune/patterns/catalog";
import { createGraphicProject } from "@rune/patterns/graphic";
import { createUiProject } from "@rune/patterns/ui";
import { describe, expect, it } from "vitest";
import { METRICS, scorePage } from "../src/score.ts";

const rng = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const hex = (r: () => number) =>
  `#${[0, 1, 2].map(() => (r() > 0.5 ? "F" : "1") + (r() > 0.5 ? "E" : "0")).join("")}`;

/** The same design with positions shifted, type sizes scrambled and clashing colours. */
function broken(doc: RuneDocument, seed: number): RuneDocument {
  const copy = structuredClone(doc);
  const r = rng(seed);
  const width = copy.pages[copy.pageOrder[0] as string]?.artboard?.width ?? 1280;
  for (const node of Object.values(copy.nodes) as RuneNode[]) {
    if (node.type === "root" || node.type === "section") continue;
    const s = node.style.base as Record<string, unknown>;
    const jitter = () => Math.round((r() - 0.5) * width * 0.16);
    if (s.position === "absolute") {
      if (typeof s.left === "number") s.left += jitter();
      if (typeof s.top === "number") s.top += jitter();
    } else {
      s.marginLeft = Math.round(r() * width * 0.08);
      s.marginTop = Math.round(r() * width * 0.06);
    }
    if (typeof s.fontSize === "number") s.fontSize = Math.max(6, s.fontSize * (0.5 + r() * 1.4));
    if (s.color) s.color = hex(r);
    if (s.backgroundColor) s.backgroundColor = hex(r);
  }
  return copy;
}

const projects = [
  ...catalogFor("graphic").map((e) =>
    createGraphicProject(e.id, { name: "t", ids: sequentialIds() }),
  ),
  ...catalogFor("ui").map((e) => createUiProject(e.id, { name: "t", ids: sequentialIds() })),
];

describe("scores against our own templates", () => {
  const rows: { name: string; good: number; bad: number; parts: string }[] = [];
  projects.forEach((doc, i) => {
    const name = catalogFor(doc.meta.kind).find((_, k) => k === (i < 28 ? i : i - 28))?.id ?? "";
    let good = 0;
    let bad = 0;
    const parts = Object.fromEntries(METRICS.map((k) => [k, [0, 0]]));
    const n = doc.pageOrder.length;
    const spoiled = broken(doc, i + 7);
    for (const pageId of doc.pageOrder) {
      const a = scorePage(doc, pageId);
      const b = scorePage(spoiled, pageId);
      good += a.overall / n;
      bad += b.overall / n;
      for (const k of METRICS) {
        parts[k]![0]! += a.metrics[k].score / n;
        parts[k]![1]! += b.metrics[k].score / n;
      }
    }
    rows.push({
      name,
      good,
      bad,
      parts: METRICS.map((k) => `${parts[k]![0]!.toFixed(2)}/${parts[k]![1]!.toFixed(2)}`).join(
        " ",
      ),
    });
  });

  it("writes the table", () => {
    writeFileSync(
      new URL("../../../.tmp/sheets/engine-scores.txt", import.meta.url),
      [
        `template | overall good/broken | ${METRICS.join(" ")}`,
        ...rows.map((r) => `${r.name} | ${r.good.toFixed(2)}/${r.bad.toFixed(2)} | ${r.parts}`),
      ].join("\n"),
    );
  });

  it("scores every template well above its broken copy", () => {
    expect(rows.filter((r) => r.good - r.bad < 0.1).map((r) => r.name)).toEqual([]);
    const margin = rows.reduce((sum, r) => sum + r.good - r.bad, 0) / rows.length;
    expect(margin).toBeGreaterThan(0.3);
    expect(rows.filter((r) => r.good < 0.75).map((r) => r.name)).toEqual([]);
  });
});
