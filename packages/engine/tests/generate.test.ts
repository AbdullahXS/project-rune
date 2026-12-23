import {
  commit,
  createId,
  type ImageAsset,
  type RuneDocument,
  validateDocument,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { contentOf } from "../src/content.ts";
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

describe("artwork is kept", () => {
  const SHAPES_OF = [
    { name: "square", width: 1080, height: 1080 },
    { name: "story", width: 1080, height: 1920 },
    { name: "wide", width: 1600, height: 900 },
  ];

  /** A square frame whose only artwork is a drawing at its foot. */
  const drawn = () => {
    const made = generate({
      target: "graphic",
      width: 1080,
      height: 1080,
      content: contents.usual!,
      seed: 3,
    }).find((c) => c.id.startsWith("words-top"));
    expect(made).toBeDefined();
    return made!.doc;
  };

  /** The same, with an uploaded picture in place of the drawing. */
  const photographed = () =>
    generate({
      target: "graphic",
      width: 1080,
      height: 1080,
      content: contents.pictured!,
      assets: { [picture.id]: picture },
      seed: 1,
    })[0]!.doc;

  /** What the artwork on a page is, however its asset is numbered. */
  const artwork = (doc: RuneDocument, pageId: string) => {
    const content = contentOf(doc, pageId);
    return (content.pictures ?? [])
      .map((id) => {
        const { id: _, ...rest } = doc.assets[id]!;
        return JSON.stringify(rest);
      })
      .sort();
  };

  for (const [kind, make] of [
    ["a drawing", drawn],
    ["an uploaded picture", photographed],
  ] as const) {
    it(`finds ${kind}`, () => {
      const doc = make();
      expect(artwork(doc, doc.pageOrder[0]!)).toHaveLength(1);
    });

    for (const size of SHAPES_OF) {
      it(`keeps ${kind} at ${size.name}, and in other versions`, () => {
        const doc = make();
        const page = doc.pageOrder[0]!;
        const own = artwork(doc, page);
        const request = { ...versionsOf(doc, page), ...size, count: 8 };
        const found = generate(request);
        expect(found.length).toBeGreaterThan(1);
        for (const c of found) {
          const added = addFrame(doc, c.doc, "Version");
          expect(artwork(added.preview, added.pageId), c.name).toEqual(own);
          // The project's own asset is used, not a second copy or a different drawing.
          expect(Object.keys(added.preview.assets), c.name).toEqual(Object.keys(doc.assets));
        }
        if (size.width === 1080 && size.height === 1080) return;
        const made = adapt(doc, page, size);
        expect(artwork(made.preview, made.pageId)).toEqual(own);
        expect(made.omitted).toEqual([]);
        const words = (p: string) =>
          measure(made.preview, p)
            .boxes.map((b) => b.text?.content ?? "")
            .filter(Boolean)
            .sort();
        expect(words(made.pageId)).toEqual(words(page));
      });
    }
  }

  it("keeps every one of several pictures, also on a web page", () => {
    const other: ImageAsset = { ...picture, id: "a_photobread02", name: "Cheese" };
    for (const target of ["graphic", "website", "ui"] as const) {
      const size = target === "ui" ? [390, 844] : [1280, 800];
      const found = generate({
        target,
        width: size[0]!,
        height: size[1]!,
        content: { title: "Two things", pictures: [picture.id, other.id] },
        assets: { [picture.id]: picture, [other.id]: other },
        count: 4,
      });
      for (const c of found) {
        const used = JSON.stringify(c.doc.nodes);
        expect(used, `${target} ${c.name}`).toContain(picture.id);
        expect(used, `${target} ${c.name}`).toContain(other.id);
      }
    }
  });
});
