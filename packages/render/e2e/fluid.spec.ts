/** Smoke, fire and ink: the same picture however it is reached, and a flow that behaves. */
import { expect, type Page, test } from "@playwright/test";
import type { Layer, RuneDocument } from "@rune/document";
import type { Fluid } from "../harness/fluid.ts";
import { composition, document, effect, keys, layer, mask, shape, text, v } from "./scene.ts";

declare global {
  interface Window {
    fluid: Fluid;
  }
}

let page: Page;
const problems: string[] = [];
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("console", (m) => {
    // The page asks for an icon it does not have.
    // One test loses the graphics context on purpose.
    if (/404|Context (Lost|Restored)/.test(m.text())) return;
    if (/error|warning|WebGL/i.test(`${m.type()} ${m.text()}`)) problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto("/fluid.html");
  await page.waitForFunction(() => Boolean(window.fluid));
});
test.beforeEach(() => page.evaluate(() => window.fluid.fresh()));
test.afterEach(() => {
  expect(problems.splice(0)).toEqual([]);
});
test.afterAll(() => page.close());

const source = (set: object = {}) => ({
  id: "u_source00",
  name: "Source",
  position: v([0, 60]),
  size: v([60, 30]),
  amount: v(4),
  heat: v(3),
  push: v([0, 0]),
  ...set,
});

const look = (set: object = {}) => ({
  colors: [{ t: 0, v: "#ffffff" }],
  by: "density",
  cover: v(2),
  glow: v(0),
  ...set,
});

/** The same layer id every time, as when a document is edited. */
const flow = (set: object = {}, extra: object = {}, id = "l_flow0000") => ({
  ...layer(
    "fluid",
    {
      width: 320,
      height: 200,
      detail: 96,
      seed: 7,
      sources: [source()],
      lift: v(260),
      wind: v([15, 0]),
      swirl: v(0.4),
      turbulence: v(60),
      fade: v(0.3),
      cool: v(1),
      slow: v(0.2),
      look: look(),
      ...set,
    },
    { position: [160, 100], ...extra },
  ),
  id,
});

const scene = (layers: Layer[], extra: object = {}) => document(composition(layers, extra));

const frame = (doc: RuneDocument, time: number, name: string, options: object = {}) =>
  page.evaluate((a) => window.fluid.frame(a.doc, a.time, a.name, a.options), {
    doc,
    time,
    name,
    options,
  });
const differ = (a: string, b: string) =>
  page.evaluate(([x, y]) => window.fluid.differ(x as string, y as string), [a, b]);
const mean = (name: string, ...rect: number[]) =>
  page.evaluate((a) => window.fluid.mean(a.name, ...a.rect), { name, rect });
const fresh = () => page.evaluate(() => window.fluid.fresh());

/** Smoke, and a word that moves, sheds smoke and drags the flow along while it has an effect. */
const busy = () =>
  scene([
    flow({
      sources: [
        source(),
        source({ id: "u_word0000", layerId: "l_moving00", push: v([60, -40]), amount: v(2) }),
      ],
    }),
    {
      ...text("GO", 60, {
        position: keys([0, [60, 60]], [2, [260, 90]]),
        effects: [effect("blur", { radius: 3 })],
      }),
      id: "l_moving00",
    } as Layer,
  ]);

for (const [name, build] of [
  ["a plain source", () => scene([flow()])],
  ["a moving source with an effect", busy],
] as const) {
  test(`${name}: drawn directly, played to and gone back to are bit for bit the same`, async () => {
    const doc = build();
    const direct = await frame(doc, 1.5, "direct");
    expect(direct.steps).toBe(90);
    expect((await mean("direct"))[0]).toBeGreaterThan(0.02);

    // Drawn again, nothing is computed.
    expect((await frame(doc, 1.5, "again")).steps).toBe(0);
    expect(await differ("direct", "again")).toBe(0);

    await fresh();
    await page.evaluate((d) => window.fluid.play(d, 1.5, "played"), doc);
    expect(await differ("direct", "played")).toBe(0);

    await frame(doc, 2, "past");
    // Back from a state kept on the way, not from the start.
    const back = await frame(doc, 1.5, "back");
    expect(back.steps).toBeLessThanOrEqual(30);
    expect(await differ("direct", "back")).toBe(0);
    await frame(doc, 1.2, "between");
    await frame(doc, 1.5, "back");
    expect(await differ("direct", "back")).toBe(0);
  });
}

test("a change of look keeps the flow, a change of its source does not", async () => {
  const words = (content: string) => ({
    ...text(content, 70, { position: [160, 150] }),
    id: "l_words000",
  });
  const burning = (content: string, set: object = {}) =>
    scene([
      flow({ sources: [source({ layerId: "l_words000" })], ...set }),
      { ...words(content), start: 0, end: 10 } as Layer,
    ]);
  const first = await frame(burning("HI"), 1, "first");
  expect(first.steps).toBe(60);
  const recoloured = await frame(
    burning("HI", { look: look({ colors: [{ t: 0, v: "#ff8800" }] }) }),
    1,
    "orange",
  );
  expect(recoloured.steps).toBe(0);
  expect(await differ("first", "orange")).toBeGreaterThan(1000);
  const edited = await frame(burning("LOW"), 1, "edited");
  expect(edited.steps).toBe(60);
  expect(await differ("first", "edited")).toBeGreaterThan(1000);
});

test("words as a source give off smoke from their letters", async () => {
  const doc = scene([
    flow({
      sources: [source({ layerId: "l_words000" })],
      lift: v(0),
      wind: v([0, 0]),
      turbulence: v(0),
      swirl: v(0),
    }),
    { ...text("IIII", 90, { position: [160, 130], opacity: 0 }), id: "l_words000" } as Layer,
  ]);
  // The words are see-through, so they give nothing.
  await frame(doc, 0.3, "none");
  expect((await mean("none"))[0]).toBe(0);
  const seen = scene([
    flow({
      sources: [source({ layerId: "l_words000" })],
      lift: v(0),
      wind: v([0, 0]),
      turbulence: v(0),
      swirl: v(0),
    }),
    {
      ...text("IIII", 90, { position: [160, 130] }),
      id: "l_words000",
      start: 5,
    } as Layer,
  ]);
  await frame(seen, 0.3, "words");
  const inside = await mean("words", 90, 75, 140, 50);
  const outside = await mean("words", 0, 0, 320, 40);
  expect(inside[0]).toBeGreaterThan(0.1);
  expect(outside[0]).toBeLessThan(0.005);
});

test("with little time the picture is behind, then catches up to the same one", async () => {
  const doc = scene([flow({ detail: 160 })]);
  await frame(doc, 1.5, "whole");
  await fresh();
  let result = await frame(doc, 1.5, "hurried", { patience: 0 });
  // At the very least one step.
  expect(result).toMatchObject({ behind: true, steps: 1 });
  let draws = 1;
  while (result.behind && draws < 500) {
    result = await frame(doc, 1.5, "hurried", { patience: 8 });
    draws++;
  }
  expect(result.behind).toBe(false);
  expect(await differ("hurried", "whole")).toBe(0);
});

test("two flows in one frame run as each would alone", async () => {
  const left = flow({ width: 160, sources: [source()] }, { position: [80, 100] });
  const right = flow(
    { width: 160, seed: 99, wind: v([-30, 0]), sources: [source()] },
    { position: [240, 100] },
    "l_other000",
  );
  await frame(scene([left, right]), 1, "both");
  const both = [await mean("both", 0, 0, 160, 200), await mean("both", 160, 0, 160, 200)];
  await fresh();
  await frame(scene([left]), 1, "left");
  expect(await mean("left", 0, 0, 160, 200)).toEqual(both[0]);
  await fresh();
  await frame(scene([right]), 1, "right");
  expect(await mean("right", 160, 0, 160, 200)).toEqual(both[1]);
  expect(both[0]).not.toEqual(both[1]);
});

test("inside a composition, with a mask and an effect, also as its own matte", async () => {
  const inner = composition(
    [
      flow(
        {},
        {
          masks: [
            mask([
              [-160, -100],
              [0, -100],
              [0, 100],
              [-160, 100],
            ]),
          ],
        },
      ),
    ],
    { id: "k_inner000" },
  );
  const nested = layer(
    "comp",
    { compId: "k_inner000", offset: 0, speed: 1, volume: v(1), fadeIn: 0, fadeOut: 0 },
    { position: [160, 100], effects: [effect("blur", { radius: 4 })] },
  );
  const doc = document(composition([nested]), inner);
  await frame(doc, 1, "nested");
  const left = await mean("nested", 0, 0, 150, 200);
  const right = await mean("nested", 170, 0, 150, 200);
  expect(right[0]).toBeLessThan(0.002);
  expect(left[3]).toBeGreaterThan(0.05);
  expect((await frame(doc, 1, "again")).steps).toBe(0);
  expect(await differ("nested", "again")).toBe(0);

  // Used as its own matte: drawn twice in one frame, computed once.
  await fresh();
  const matte = flow({}, {}, "l_matte000");
  const covered = shape([320, 200], "#ff0000", {
    position: [160, 100],
    matte: { layerId: "l_matte000", mode: "alpha" },
  });
  const result = await frame(scene([matte, covered]), 1, "matted");
  expect(result.steps).toBe(60);
});

test("without fading density stays, and the flow is pushed nowhere together", async () => {
  const closed = scene([
    flow({
      walls: true,
      fade: v(0),
      sources: [source({ amount: keys([0.5, 4], [0.52, 0]), heat: keys([0.5, 3], [0.52, 0]) })],
    }),
  ]);
  const at = async (time: number) => {
    await frame(closed, time, "it");
    return (await page.evaluate(() => window.fluid.inspect())) as NonNullable<
      ReturnType<Fluid["inspect"]>
    >;
  };
  const early = await at(0.75);
  const late = await at(3);
  expect(early.density).toBeGreaterThan(20);
  expect(late.density / early.density).toBeGreaterThan(0.85);
  expect(late.density / early.density).toBeLessThan(1.15);
  // Speeds are cells per second, and so is the difference across a cell.
  expect(early.speed).toBeGreaterThan(1);
  expect(early.divergence).toBeLessThan(early.speed * 0.02);
  expect(late.divergence).toBeLessThan(late.speed * 0.02);
  console.log("conservation", late.density / early.density, early, late);
});

test("open edges hold: speeds stay small and nothing is pushed together", async () => {
  await frame(scene([flow({ detail: 160 })]), 2, "open");
  const totals = await page.evaluate(() => window.fluid.inspect());
  // Cells per second. A pressure solver that does not settle drives every cell to its limit.
  expect(totals?.fastest).toBeGreaterThan(1);
  expect(totals?.fastest).toBeLessThan(240);
  expect(totals?.divergence).toBeLessThan((totals?.speed ?? 0) * 0.05);
  console.log("open", totals);
});

test("a lost graphics context gives the same picture again", async () => {
  const doc = scene([flow()]);
  await frame(doc, 1, "before");
  await page.evaluate(() => window.fluid.lose());
  expect((await frame(doc, 1, "after")).steps).toBe(60);
  expect(await differ("before", "after")).toBe(0);
});
