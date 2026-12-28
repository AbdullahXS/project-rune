import { expect, type Page, test } from "@playwright/test";
import type { Harness } from "../harness/main.ts";
import { composition, document, shape } from "./scene.ts";

declare global {
  interface Window {
    harness: Harness;
  }
}

/** Transitions by their pixels, and the same transition out of an exported film. */

const id = "k_main0000";
let page: Page;
const errors: string[] = [];
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.harness));
});
test.afterAll(() => page.close());

/** Red for a second, then blue; one second of transition over the cut. */
function film(transition: object, second: object = {}) {
  const full: [number, number] = [320, 200];
  const a = shape(full, "#ff0000", { position: [160, 100], start: 0, end: 1 });
  const b = shape(full, "#0000ff", { position: [160, 100], start: 1, end: 2, ...second });
  b.transitionIn = { kind: "dissolve", duration: 1, from: a.id, ...transition };
  return document(composition([a, b], { width: 320, height: 200, duration: 2, fps: 24 }));
}
const probe = (doc: unknown, time: number, points: [number, number][]) =>
  page.evaluate(
    (a) => window.harness.probe(a.doc as never, a.id, a.time, { scale: 1 }, a.points as never),
    { doc, id, time, points },
  );
const near = (got: number[] | undefined, want: number[], by = 0.02) =>
  want.forEach((v, i) => {
    expect.soft(Math.abs((got?.[i] ?? -9) - v), `${got} vs ${want}`).toBeLessThan(by);
  });

const RED = [1, 0, 0, 1];
const BLUE = [0, 0, 1, 1];
const [L, M, R]: [[number, number], [number, number], [number, number]] = [
  [30, 100],
  [160, 100],
  [290, 100],
];

test("dissolve, dip, wipe, slide and push", async () => {
  near((await probe(film({}), 0.75, [M]))[0], [0.75, 0, 0.25, 1]);
  near((await probe(film({}), 1, [M]))[0], [0.5, 0, 0.5, 1]);
  near((await probe(film({}), 1.6, [M]))[0], BLUE);

  const dip = film({ kind: "dip", color: "#ffffff" });
  near((await probe(dip, 0.75, [M]))[0], [1, 0.5, 0.5, 1]);
  near((await probe(dip, 1, [M]))[0], [1, 1, 1, 1]);

  const wipe = await probe(film({ kind: "wipe", softness: 0 }), 0.75, [L, M, R]);
  near(wipe[0], BLUE);
  near(wipe[1], RED);
  near(wipe[2], RED);
  const down = await probe(film({ kind: "wipe", angle: 90 }), 1, [
    [160, 20],
    [160, 180],
  ]);
  near(down[0], BLUE);
  near(down[1], RED);

  // Moving to the right, the new clip comes in from the left.
  const slide = await probe(film({ kind: "slide" }), 0.75, [L, M, R]);
  near(slide[0], BLUE);
  near(slide[1], RED);
  expect(errors.filter((e) => /shader|WebGL|GL_/i.test(e))).toEqual([]);
});

test("a slide leaves the old clip where it is, a push takes it along", async () => {
  // Half of the old clip is green, so that its movement shows.
  const doc = (kind: string) => {
    const made = film({ kind });
    const comp = made.compositions?.[id];
    const [first] = comp?.layerOrder ?? [];
    const a = comp?.layers[first ?? ""];
    if (a?.type === "shape") {
      a.props.fillGradient = {
        type: "linear",
        angle: 90,
        stops: [
          { color: "#ff0000", at: 0 },
          { color: "#ff0000", at: 0.499 },
          { color: "#00ff00", at: 0.501 },
          { color: "#00ff00", at: 1 },
        ],
      } as never;
    }
    return made;
  };
  // A quarter of the way: 80 pixels.
  const at: [number, number][] = [
    [100, 100],
    [200, 100],
    [300, 100],
  ];
  const GREEN = [0, 1, 0, 1];
  const slid = await probe(doc("slide"), 0.75, at);
  near(slid[0], RED);
  near(slid[1], GREEN);
  const pushed = await probe(doc("push"), 0.75, at);
  near(pushed[1], RED);
  near(pushed[2], GREEN);
});

test("clips that do not fill the frame keep what lies below", async () => {
  const doc = film({ from: undefined }, { opacity: 0.5 });
  // Out of nothing: a quarter of the way in, at half opacity, over black.
  near((await probe(doc, 1.25, [M]))[0], [0, 0, 0.125, 1]);
});

test("the exported film shows what the preview shows", async () => {
  const doc = film({ kind: "wipe", softness: 0 });
  const formats = await page.evaluate(() => window.harness.videoFormats(320, 200, 24));
  const out = await page.evaluate(
    (a) =>
      window.harness.video(a.doc as never, a.id, a.format, [
        [30, 100],
        [290, 100],
      ]),
    { doc, id, format: formats[0] as never },
  );
  expect(out.stamps).toHaveLength(48);
  const red = (c: number[] | undefined) => (c?.[0] ?? 0) > 200 && (c?.[2] ?? 255) < 60;
  const blue = (c: number[] | undefined) => (c?.[2] ?? 0) > 200 && (c?.[0] ?? 255) < 60;
  // The edge runs from left to right between 0.5 s and 1.5 s.
  for (const [frame, left, right] of [
    [11, red, red],
    [18, blue, red],
    [30, blue, red],
    [36, blue, blue],
  ] as const) {
    const [l, r] = out.colors[frame] ?? [];
    expect.soft([left(l), right(r)], `frame ${frame}: ${l} ${r}`).toEqual([true, true]);
    const shown = await probe(doc, frame / 24, [L, R]);
    near(
      shown[0]?.map((v) => v * 255),
      l as number[],
      14,
    );
    near(
      shown[1]?.map((v) => v * 255),
      r as number[],
      14,
    );
  }
});
