import { expect, type Page, test } from "@playwright/test";
import type { Harness } from "../harness/main.ts";
import { composition, document, keys, shape, text } from "./scene.ts";

declare global {
  interface Window {
    harness: Harness;
  }
}

const id = "k_main0000";
let page: Page;
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.harness));
});
test.afterAll(() => page.close());

// Red on the left, a colour that changes over time on the right. 321 wide: an odd size.
const scene = () =>
  document(
    composition(
      [
        shape([160, 181], "#cc3322", { position: [80, 90.5] }),
        shape(
          [161, 181],
          null,
          { position: [240.5, 90.5] },
          { fill: keys([0, "#1144cc"], [0.5, "#22aa44"]) },
        ),
      ],
      { width: 321, height: 181, duration: 1, fps: 24 },
    ),
  );

test("video in every format this device encodes, decoded again", async () => {
  const formats = await page.evaluate(() => window.harness.videoFormats(1280, 720, 30));
  console.log(`formats: ${formats.join(", ")}`);
  expect(formats.some((f) => f.startsWith("mp4"))).toBe(true);
  expect(formats.some((f) => f.startsWith("webm"))).toBe(true);
  for (const format of formats) {
    const out = await page.evaluate(
      (a) =>
        window.harness.video(a.doc as never, a.id, a.format, [
          [60, 90],
          [250, 90],
        ]),
      { doc: scene(), id, format },
    );
    expect.soft(out.type).toBe(format.startsWith("mp4") ? "video/mp4" : "video/webm");
    // 4:2:0 needs even sides.
    expect.soft([out.width, out.height], format).toEqual([320, 180]);
    expect.soft(out.stamps.length, format).toBe(24);
    out.stamps.forEach((t, n) => {
      expect.soft(Math.abs(t - n / 24), `${format} frame ${n}`).toBeLessThan(0.002);
    });
    expect.soft(out.progress.at(-1), format).toBe(24);
    expect.soft(out.space, format).toMatchObject({ matrix: "bt709", primaries: "bt709" });
    const near = (got: number[] | undefined, want: number[]) =>
      want.forEach((value, i) => {
        expect.soft(Math.abs((got?.[i] ?? -1) - value), `${format} ${got}`).toBeLessThan(10);
      });
    near(out.colors[0]?.[0], [0xcc, 0x33, 0x22]);
    near(out.colors[0]?.[1], [0x11, 0x44, 0xcc]);
    near(out.colors[23]?.[1], [0x22, 0xaa, 0x44]);
  }
});

test("cancelling stops the export", async () => {
  const out = await page.evaluate((a) => window.harness.abort(a.doc as never, a.id, "webm-vp9"), {
    doc: scene(),
    id,
  });
  expect(out.name).toBe("AbortError");
  expect(out.frames).toBe(2);
});

test("a transparent picture keeps straight colour and alpha", async () => {
  const doc = document(
    composition([shape([100, 100], "#ff8040", { position: [50, 50], opacity: 0.25 })]),
  );
  const out = await page.evaluate(
    (a) =>
      window.harness.picture(a.doc as never, a.id, 2, [
        [100, 100],
        [500, 300],
      ]),
    { doc, id },
  );
  expect([out.width, out.height]).toEqual([640, 400]);
  const [inside, outside] = out.colors;
  [255, 128, 64, 64].forEach((value, i) => {
    expect(Math.abs((inside?.[i] ?? -9) - value)).toBeLessThanOrEqual(2);
  });
  expect(outside?.[3]).toBe(0);
});

test("a numbered sequence in a zip", async () => {
  const files = await page.evaluate((a) => window.harness.sequence(a.doc as never, a.id), {
    doc: scene(),
    id,
  });
  expect(files.map((f) => f.name)).toEqual(
    Array.from({ length: 5 }, (_, i) => `frame_0000${i}.png`),
  );
  expect(files.every((f) => f.signature === "PNG")).toBe(true);
});

test("refusals are clear sentences", async () => {
  const fail = (doc: unknown, scale: number) =>
    page.evaluate((a) => window.harness.failure(a.doc as never, a.id, a.scale), { doc, id, scale });
  expect(await fail(scene(), 1000)).toMatchObject({ name: "ExportError", code: "too-large" });
  const lost = document(composition([text("Hi", 40, {}, { font: { token: "font.gone" } })]));
  const missing = await fail(lost, 1);
  expect(missing?.code).toBe("missing");
  expect(missing?.message).toContain("Gone Grotesk");
});
