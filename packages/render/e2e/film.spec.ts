import { expect, type Page, test } from "@playwright/test";
import type { MediaHarness } from "../harness/media.ts";
import { composition, document, layer, v } from "./scene.ts";

declare global {
  interface Window {
    media: MediaHarness;
  }
}

/** Stand-ins for footage and point tracking, on real files through the real decoder. */

test.use({ launchOptions: { args: ["--enable-gpu", "--ignore-gpu-blocklist"] } });
const id = "k_main0000";
let page: Page;
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("pageerror", (error) => console.log(`page: ${error.message}`));
  await page.goto("/media.html");
  await page.waitForFunction(() => Boolean(window.media));
});
test.afterAll(() => page.close());

test("a proxy shows the same frames as its footage, and a jump costs far less", async () => {
  const [fps, count] = [30, 150];
  await page.evaluate(
    (a) =>
      window.media.make("v_big", {
        container: "mp4",
        video: { codec: "avc", times: a.times, width: 1920, height: 1080 },
      }),
    { times: Array.from({ length: count }, (_, n) => n / fps) },
  );
  const clip = layer(
    "video",
    { assetId: "v_big", offset: 0, speed: 1, volume: v(1), fadeIn: 0, fadeOut: 0 },
    { position: [160, 90], scale: [1 / 6, 1 / 6], end: 600 },
  );
  const doc = document(composition([clip], { width: 320, height: 180, duration: 5, fps }));
  (doc.assets as Record<string, unknown>).v_big = {
    id: "v_big",
    kind: "video",
    name: "Big",
    origin: "upload",
    storage: {
      key: "v_big",
      sha256: "v_big",
      bytes: 1,
      duration: count / fps,
      mime: "video/mp4",
      width: 1920,
      height: 1080,
      fps,
      hasAudio: false,
    },
  };
  const frames = [0, 1, 2, 100, 3, 149, 64, 63, 31];
  const numbers = () =>
    page.evaluate((a) => window.media.numbers(a.doc as never, a.id, a.times), {
      doc,
      id,
      times: frames.map((n) => n / fps),
    });
  expect(await numbers()).toEqual(frames);
  const made = await page.evaluate(() => window.media.stand("v_big"));
  const times = made.original.pixels / made.proxy.pixels;
  console.log(
    `jump: ${(made.original.pixels / 1e6).toFixed(1)} M pixels decoded on average, proxy ${(made.proxy.pixels / 1e6).toFixed(1)} M (${times.toFixed(1)} times less)`,
  );
  expect(made.proxy).toMatchObject({ width: 1280, height: 720, frames: count });
  expect(times).toBeGreaterThan(4);
  expect(made.shares.at(-1)).toBeGreaterThan(0.9);
  expect(await numbers()).toEqual(frames);
  await page.evaluate(() => window.media.forget("v_big"));
  expect(await numbers()).toEqual(frames);
});

test("a point is followed forwards and backwards through encoded footage", async () => {
  const fps = 25;
  const path = Array.from({ length: 50 }, (_, f): [number, number] => [
    200 + f * 9.3,
    270 + 90 * Math.sin(f / 7),
  ]);
  await page.evaluate((a) => window.media.wander("v_walk", a.path, a.fps), { path, fps });
  const off = async (from: number, way: 1 | -1) => {
    const order = way > 0 ? path.slice(from) : path.slice(0, from + 1).reverse();
    const got = await page.evaluate((a) => window.media.follow("v_walk", a.times, a.x, a.y, 24), {
      times: order.map((_, i) => (from + way * i) / fps),
      x: (order[0]?.[0] ?? 0) - 0.5,
      y: (order[0]?.[1] ?? 0) - 0.5,
    });
    if (!("tracked" in got)) throw new Error("nothing to follow");
    expect(got.tracked).toHaveLength(order.length);
    const errors = got.tracked.map((p, i) =>
      Math.hypot(p.x + 0.5 - (order[i]?.[0] ?? 0), p.y + 0.5 - (order[i]?.[1] ?? 0)),
    );
    return Math.max(...errors);
  };
  const [ahead, back] = [await off(20, 1), await off(20, -1)];
  console.log(
    `tracking encoded footage: at most ${ahead.toFixed(2)} px off, backwards ${back.toFixed(2)}`,
  );
  expect(ahead).toBeLessThan(1);
  expect(back).toBeLessThan(1);
});
