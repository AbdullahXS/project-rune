import { commit, createId, type ImageAsset, validateDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { adapt, addFrame, versionsOf } from "../src/frames.ts";
import {
  alike,
  type GenerateRequest,
  generate,
  generateSteps,
  problems,
  signature,
} from "../src/generate.ts";
import { measure } from "../src/measure.ts";
import { contrastFailures } from "../src/score.ts";
import { collisions } from "../src/styles.ts";
import { graphic, site, ui } from "./fixtures.ts";

const picture: ImageAsset = {
  id: "a_photobread01",
  kind: "image",
  name: "Bread",
  origin: "upload",
  storage: {
    key: "k",
    mime: "image/png",
    bytes: 10,
    width: 1200,
    height: 800,
    sha256: "a".repeat(64),
  },
};

const contents: Record<string, GenerateRequest["content"]> = {
  usual: {
    eyebrow: "Saturday market",
    title: "Fresh from the valley",
    text: "Bread, cheese and fruit from twelve growers, every week by the old harbour.",
    items: ["Sourdough baked at dawn", "Goat cheese from Hilltop", "Pears and late plums"],
    action: "Plan a visit",
  },
  empty: { title: "", text: "", items: [] },
  "long words": {
    title: "Donaudampfschifffahrtsgesellschaftskapitänswitwenrente",
    text: "Supercalifragilisticexpialidocious".repeat(4),
    action: "Jetzt unverbindlich beraten lassen und Termin vereinbaren",
  },
  rtl: {
    title: "مرحبا بكم في السوق",
    text: "خبز وجبن وفاكهة كل أسبوع",
    items: ["خبز", "جبن"],
    action: "زورونا",
  },
  one: { title: "Open", items: ["Only one"] },
  twenty: {
    title: "Programme",
    items: Array.from({ length: 20 }, (_, i) => `Session ${i + 1}: notes from the field`),
  },
  pictured: { title: "Our bread", text: "Baked at dawn.", pictures: [picture.id] },
};

const SIZES: [GenerateRequest["target"], number, number][] = [
  ["graphic", 1080, 1080],
  ["graphic", 1080, 1920],
  ["graphic", 1920, 1080],
  ["graphic", 1050, 600],
  ["graphic", 728, 90],
  ["graphic", 160, 600],
  ["ui", 390, 844],
  ["ui", 1440, 900],
];

const words = (request: GenerateRequest, omitted: string[]) =>
  omitted.length ? null : [request.content.title, request.content.action].filter((t) => t?.trim());

describe("generate", () => {
  for (const [name, content] of Object.entries(contents)) {
    it(`always gives sound compositions for ${name} content`, () => {
      const bad: string[] = [];
      for (const [i, [target, width, height]] of SIZES.entries()) {
        const request: GenerateRequest = {
          target,
          width,
          height,
          content,
          assets: { [picture.id]: picture },
          purpose: ["market", "event", "report"][i % 3],
          seed: i,
          count: 4,
        };
        const found = generate(request);
        const at = `${target} ${width}x${height}`;
        expect(found.length, at).toBeGreaterThan(0);
        for (const c of found) {
          expect(validateDocument(c.doc).ok, at).toBe(true);
          const m = measure(c.doc, c.doc.pageOrder[0]!);
          const outside = m.boxes.filter(
            (b) =>
              (b.text || b.node.type === "button") &&
              (b.x < -2 || b.y < -2 || b.x + b.width > width + 2 || b.y + b.height > height + 2),
          );
          if (outside.length) bad.push(`${at} ${c.id}: outside ${outside[0]!.text?.content}`);
          if (contrastFailures(c.doc, m).failures.length) bad.push(`${at} ${c.id}: faint`);
          // A canvas this small cannot hold a whole long list or long sentence, but says so.
          if (problems(c.doc)) bad.push(`${at} ${c.id}: ${problems(c.doc)} problems`);
          const all = m.boxes.map((b) => b.text?.content ?? "").join(" ");
          for (const word of words(request, c.omitted) ?? []) {
            if (!all.includes(word!)) bad.push(`${at} ${c.id}: lost ${word}`);
          }
        }
      }
      expect(bad).toEqual([]);
    }, 120_000);
  }

  const request: GenerateRequest = {
    target: "graphic",
    width: 1080,
    height: 1350,
    content: contents.usual!,
    purpose: "market",
  };

  it("gives eight clearly different ones, the same every time, without long steps", () => {
    const started = performance.now();
    const steps = generateSteps({ ...request, seed: 41 });
    let longest = 0;
    let found: Extract<ReturnType<typeof steps.next>, { done: true }>["value"];
    for (;;) {
      const at = performance.now();
      const next = steps.next();
      longest = Math.max(longest, performance.now() - at);
      if (next.done) {
        found = next.value;
        break;
      }
    }
    // Generous next to the 1 s and 100 ms asked for on a desktop: test machines are shared.
    expect(performance.now() - started).toBeLessThan(4000);
    expect(longest).toBeLessThan(400);
    expect(found).toHaveLength(8);
    const shapes = found.map((c) => signature(c.doc));
    for (let i = 0; i < shapes.length; i++) {
      for (let j = i + 1; j < shapes.length; j++)
        expect(alike(shapes[i]!, shapes[j]!)).toBeLessThan(0.75);
    }
    expect(found.map((c) => c.score.overall)).toEqual(
      [...found.map((c) => c.score.overall)].sort((a, b) => b - a),
    );
    expect(generate({ ...request, seed: 41 })).toBe(found);
    expect(generate({ ...request, seed: 42 }).map((c) => c.id)).not.toEqual(found.map((c) => c.id));
  });

  it("makes website pages that hold up, with only the words given", () => {
    for (const seed of [0, 1, 2, 3]) {
      for (const c of generate({ ...request, target: "website", seed, count: 3 })) {
        expect(validateDocument(c.doc).ok).toBe(true);
        expect(contrastFailures(c.doc, measure(c.doc, c.doc.pageOrder[0]!)).failures).toEqual([]);
        expect(c.score.metrics.responsive.score, c.name).toBeGreaterThan(0.9);
        expect(JSON.stringify(c.doc.nodes)).not.toMatch(/Let us make|Talk to us|Why us/);
      }
    }
  });
});

describe("frames in an open project", () => {
  const before = (doc: ReturnType<typeof graphic>) => structuredClone(doc);

  it("adds other versions as new frames and leaves the original alone", () => {
    for (const doc of [graphic("gfx-event"), ui("ui-banking"), site("restaurant")]) {
      const copy = before(doc);
      const page = doc.pageOrder[0]!;
      const [best] = generate({ ...versionsOf(doc, page), count: 2 });
      const made = addFrame(doc, best!.doc, "Version");
      expect(doc).toEqual(copy);
      expect(validateDocument(made.preview).ok).toBe(true);
      expect(made.preview.pageOrder).toHaveLength(doc.pageOrder.length + 1);
      expect(made.preview.dna).toEqual(doc.dna);
      const redo = commit(doc, made.operations, { actor: "user", ids: createId, maxOps: 20_000 });
      expect(redo.ok).toBe(true);
    }
  });

  it("adapts a frame to other sizes, resizing when it can and rearranging when not", () => {
    const doc = graphic("gfx-event");
    const page = doc.pageOrder[0]!;
    const { width, height } = doc.pages[page]!.artboard!;
    expect(adapt(doc, page, { width: width * 2, height: height * 2 }).method).toBe("resized");
    for (const size of [
      { width: 1080, height: 1920 },
      { width: 1920, height: 1080 },
      { width: 728, height: 90 },
    ]) {
      const made = adapt(doc, page, size);
      expect(validateDocument(made.preview).ok).toBe(true);
      expect(made.preview.pages[made.pageId]?.artboard).toEqual(size);
      expect(collisions(made.preview, [made.pageId]), `${size.width}x${size.height}`).toBe(0);
      expect(made.preview.pages[page]).toEqual(doc.pages[page]);
    }
    expect(() =>
      adapt(site("restaurant"), site("restaurant").pageOrder[0]!, { width: 1, height: 1 }),
    ).toThrow();
  });
});
