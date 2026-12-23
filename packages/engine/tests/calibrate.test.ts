import { writeFileSync } from "node:fs";
import { type RuneDocument, type RuneNode, sequentialIds } from "@rune/document";
import { catalogFor } from "@rune/patterns/catalog";
import { createGraphicProject } from "@rune/patterns/graphic";
import { createUiProject } from "@rune/patterns/ui";
import { describe, expect, it } from "vitest";
import { crossings } from "../src/legibility.ts";
import { measure } from "../src/measure.ts";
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
    expect(rows.filter((r) => r.good - r.bad < 0.05).map((r) => r.name)).toEqual([]);
    const margin = rows.reduce((sum, r) => sum + r.good - r.bad, 0) / rows.length;
    expect(margin).toBeGreaterThan(0.3);
    expect(rows.filter((r) => r.good < 0.75).map((r) => r.name)).toEqual([]);
  });
});

/** The same design with its largest words moved on top of its largest drawing. */
function overArt(doc: RuneDocument): RuneDocument | undefined {
  const pageId = doc.pageOrder[0] as string;
  const m = measure(doc, pageId);
  const art = m.boxes
    .filter(
      (b) => b.node.type === "vector" && b.width < m.width * 0.9 && (b.style.opacity ?? 1) >= 0.5,
    )
    .sort((a, b) => b.width * b.height - a.width * a.height)[0];
  const words = m.boxes
    .filter((b) => b.node.type === "heading")
    .sort((a, b) => b.text!.size - a.text!.size)[0];
  if (!art || !words || art.width < 200) return undefined;
  const copy = structuredClone(doc);
  const node = copy.nodes[words.id.split("/").at(-1) as string]!;
  Object.assign(node.style.base, {
    position: "absolute",
    left: Math.round(art.x),
    top: Math.round(art.y + art.height * 0.4),
    width: Math.round(words.width),
  });
  // Lift it out of its column so it lands where it is put.
  const section = copy.nodes[copy.nodes[copy.pages[pageId]!.rootId]!.children[0] as string]!;
  const parent = copy.nodes[node.parentId as string]!;
  parent.children = parent.children.filter((id) => id !== node.id);
  section.children.push(node.id);
  node.parentId = section.id;
  return copy;
}

describe("words over artwork", () => {
  it("has none in our own templates", () => {
    const found = projects.flatMap((doc) =>
      doc.pageOrder.flatMap((id) =>
        crossings(doc, measure(doc, id)).map((c) => c.box.text!.content),
      ),
    );
    expect(found).toEqual([]);
  });

  it("is caught, and caps the total whatever else is right", () => {
    let tried = 0;
    const missed: string[] = [];
    for (const doc of projects) {
      const spoiled = overArt(doc);
      if (!spoiled) continue;
      tried++;
      const pageId = doc.pageOrder[0] as string;
      const good = scorePage(doc, pageId);
      const bad = scorePage(spoiled, pageId);
      if (
        bad.metrics.legibility.score > 0.6 ||
        bad.overall > 0.75 ||
        bad.overall > good.overall - 0.1
      ) {
        missed.push(
          `${projects.indexOf(doc)} good ${good.overall} ${good.metrics.overflow.score} bad ${bad.overall} ${bad.metrics.legibility.score}`,
        );
      }
    }
    expect(tried).toBeGreaterThan(8);
    expect(missed).toEqual([]);
  });
});
