import { mkdirSync, writeFileSync } from "node:fs";
import { type RuneDocument, type RuneNode, sequentialIds } from "@rune/document";
import { TEMPLATES } from "@rune/patterns";
import { catalogFor } from "@rune/patterns/catalog";
import { createGraphicProject } from "@rune/patterns/graphic";
import { createUiProject } from "@rune/patterns/ui";
import { describe, expect, it } from "vitest";
import { crossings } from "../src/legibility.ts";
import { measure } from "../src/measure.ts";
import { METRICS, scorePage } from "../src/score.ts";
import { site } from "./fixtures.ts";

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

/** Drawings, tiles, photo frames and logos are not typeset pages, so there is nothing to compare. */
const WORDLESS = new Set(["Illustrations", "Patterns", "Photo layouts", "Logos"]);
const graphics = catalogFor("graphic").filter((e) => !WORDLESS.has(e.category));
const kits = catalogFor("ui");
const projects = [
  ...graphics.map((e) => createGraphicProject(e.id, { name: "t", ids: sequentialIds() })),
  ...kits.map((e) => createUiProject(e.id, { name: "t", ids: sequentialIds() })),
];

/** Words that belong into the drawing. Each was looked at in every size it is offered in. */
const IN_THE_DRAWING: Record<string, string> = {
  "gfx-ad-opera": "The O of LOUD is the singer's mouth, so the other letters stand close to it",
  "gfx-ad-swim": "The water rises over the feet of the words",
  "gfx-ad-savings": "The point in 3.1% is a sprout",
  "gfx-invite-wedding": "One name stands above the edge of the plate, the other below it",
};
/** Scored low for something that is not a fault here. */
const LOW_ON_PURPOSE: Record<string, string> = {
  ...IN_THE_DRAWING,
  "gfx-ad-paint": "Six strips of colour, each with its name at its own edge",
  "gfx-pack-candle": "A round lid with a name in the middle; what fills it is the drawing",
  "gfx-pack-matches": "The matches fill the box; the words are small beside them",
};

const names = [...graphics, ...kits].map((e) => e.id);
const byCatalogue = (a: string, b: string) => names.indexOf(a) - names.indexOf(b);

describe("scores against our own templates", () => {
  const rows: { name: string; good: number; bad: number; parts: string }[] = [];
  projects.forEach((doc, i) => {
    const name = names[i] ?? "";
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
    const sheets = new URL("../../../.tmp/sheets/", import.meta.url);
    mkdirSync(sheets, { recursive: true });
    writeFileSync(
      new URL("engine-scores.txt", sheets),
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
    // Exactly these: a template that gets better leaves the list, and no other may join it unseen.
    expect(rows.filter((r) => r.good < 0.75).map((r) => r.name)).toEqual(
      Object.keys(LOW_ON_PURPOSE).sort(byCatalogue),
    );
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
  // Lift it out of its column so it lands where it is put.
  const section = copy.nodes[copy.nodes[copy.pages[pageId]!.rootId]!.children[0] as string]!;
  const parent = copy.nodes[node.parentId as string]!;
  parent.children = parent.children.filter((id) => id !== node.id);
  section.children.push(node.id);
  node.parentId = section.id;
  const put = (to: { x: number; y: number }) =>
    Object.assign(node.style.base, {
      position: "absolute",
      left: Math.round(to.x),
      top: Math.round(to.y + art.height * 0.4),
      width: Math.round(words.width),
    });
  put(art);
  // Without the words in their column the drawing may have moved up.
  put(measure(copy, pageId).boxes.find((b) => b.id === art.id) ?? art);
  return copy;
}

describe("words over artwork", () => {
  it("has none in our own templates, except where they belong into the drawing", () => {
    const found = projects.flatMap((doc, i) =>
      doc.pageOrder.some((id) => crossings(doc, measure(doc, id)).length) ? [names[i]] : [],
    );
    expect(found).toEqual(Object.keys(IN_THE_DRAWING).sort(byCatalogue));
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

describe("collisions, canvas and narrow screens", () => {
  const page = (doc: RuneDocument) => doc.pageOrder[0] as string;
  const metric = (doc: RuneDocument, key: "collisions" | "canvas" | "responsive") =>
    scorePage(doc, page(doc)).metrics[key].score;

  it("sees one element dropped onto another", () => {
    const doc = projects.find((d) => d.pageOrder.length && metric(d, "collisions") === 1)!;
    const copy = structuredClone(doc);
    const m = measure(copy, page(copy));
    const [a, b] = m.boxes.filter((x) => x.text?.content.trim());
    const section = copy.nodes[copy.nodes[copy.pages[page(copy)]!.rootId]!.children[0]!]!;
    const node = copy.nodes[b!.id.split("/").at(-1)!]!;
    const parent = copy.nodes[node.parentId as string]!;
    parent.children = parent.children.filter((id) => id !== node.id);
    section.children.push(node.id);
    node.parentId = section.id;
    Object.assign(node.style.base, {
      position: "absolute",
      left: Math.round(a!.x),
      top: Math.round(a!.y),
      width: Math.round(a!.width),
    });
    expect(metric(copy, "collisions")).toBeLessThan(0.7);
  });

  it("sees a design squeezed into a corner", () => {
    const doc = projects[0]!;
    const copy = structuredClone(doc);
    for (const node of Object.values(copy.nodes)) {
      const s = node.style.base as Record<string, unknown>;
      if (node.type === "section") continue;
      for (const key of ["left", "top", "width", "height", "fontSize"]) {
        if (typeof s[key] === "number") s[key] = Math.max(6, Math.round((s[key] as number) * 0.3));
      }
    }
    expect(metric(copy, "canvas")).toBeLessThan(metric(doc, "canvas") - 0.3);
  });

  it("sees a page that cannot narrow", () => {
    const doc = site("restaurant");
    expect(metric(doc, "responsive")).toBeGreaterThan(0.9);
    const copy = structuredClone(doc);
    for (const node of Object.values(copy.nodes)) {
      if (node.type !== "frame") continue;
      node.style.tablet = {};
      node.style.mobile = {};
      if (node.style.base.display === "flex") node.style.base.flexWrap = "nowrap";
    }
    for (const node of Object.values(copy.nodes)) {
      if (node.type === "heading") Object.assign(node.style.base, { width: 900 });
    }
    expect(metric(copy, "responsive")).toBeLessThan(0.7);
  });
});

describe("website templates", () => {
  it("every page scores well, and above a copy with scrambled type and colours", () => {
    const rows = TEMPLATES.flatMap((template, i) => {
      const doc = site(template.id);
      const spoiled = broken(doc, i + 3);
      return doc.pageOrder.map((id) => ({
        at: `${template.id}/${doc.pages[id]!.name}`,
        good: scorePage(doc, id),
        bad: scorePage(spoiled, id).overall,
      }));
    });
    const poor = rows
      .filter((r) => r.good.overall < 0.85)
      .map(
        (r) =>
          `${r.at} ${r.good.overall} ${METRICS.filter((k) => r.good.metrics[k].score < 0.8).join()}`,
      );
    expect(poor).toEqual([]);
    expect(rows.filter((r) => r.good.overall - r.bad < 0.1).map((r) => r.at)).toEqual([]);
  }, 120_000);
});
