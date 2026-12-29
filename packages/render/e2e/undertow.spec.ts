/** The film with footage and sound: stills, the mix and, with RUNE_FILM=1, the whole video. */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import type { FilmHarness } from "../harness/film.ts";
import { UNDERTOW_FILES } from "../samples/undertow.ts";

declare global {
  interface Window {
    film: FilmHarness;
  }
}

const OUT = "test-results/undertow";
const only = process.env.RUNE_AT?.split(",").map(Number);
const TIMES = only ?? [
  0.5, 1.2, 1.8, 2.05, 2.4, 2.6, 3.1, 3.6, 4.2, 4.4, 4.6, 5, 5.55, 6.4, 7.05, 7.35, 7.55, 7.8, 8.6,
  9.6,
];

/** Files are kept between runs in test-results; delete that folder to make them again. */
async function open(page: Page) {
  mkdirSync(OUT, { recursive: true });
  // Too large for the test protocol, so the page fetches them.
  await page.route("**/kept/*", (route) =>
    route.fulfill({ path: `${OUT}/file-${route.request().url().split("/").pop()}` }),
  );
  await page.goto("/film.html");
  await page.waitForFunction(() => Boolean(window.film));
  for (const name of Object.keys(UNDERTOW_FILES) as (keyof typeof UNDERTOW_FILES)[]) {
    const path = `${OUT}/file-${name}`;
    const kept = existsSync(path);
    const made = await page.evaluate(([n, b, s]) => window.film.file(n, b, s), [
      name,
      kept,
      Boolean(process.env.CI),
    ] as const);
    if (!kept) writeFileSync(path, Buffer.from(made, "base64"));
  }
}

test("the film with footage renders", async ({ page }) => {
  test.setTimeout(400_000);
  await open(page);
  for (const time of TIMES) {
    const png = await page.evaluate((t) => window.film.still(t, 0.5), time);
    writeFileSync(`${OUT}/${time.toFixed(2)}.png`, Buffer.from(png, "base64"));
  }
});

test("its mix is loud enough, never clipped, and hits where the picture cuts", async ({ page }) => {
  test.setTimeout(400_000);
  await open(page);
  const wav = Buffer.from(await page.evaluate(() => window.film.sound()), "base64");
  writeFileSync(`${OUT}/undertow.wav`, wav);
  const count = (wav.length - 44) / 4;
  expect(count).toBe(48000 * 10);
  const level = (from: number, to: number) => {
    let sum = 0;
    for (let i = Math.round(from * 48000); i < to * 48000; i++)
      sum += wav.readInt16LE(44 + i * 4) ** 2;
    return Math.sqrt(sum / ((to - from) * 48000)) / 32768;
  };
  let peak = 0;
  let clipped = 0;
  for (let i = 0; i < count * 2; i++) {
    const v = Math.abs(wav.readInt16LE(44 + i * 2)) / 32768;
    peak = Math.max(peak, v);
    if (v > 0.999) clipped++;
  }
  console.log({ peak, clipped, open: level(0.2, 1), hit: level(2, 2.3), end: level(9.8, 10) });
  expect(peak).toBeGreaterThan(0.5);
  expect(clipped).toBeLessThan(20);
  expect(level(2, 2.2)).toBeGreaterThan(2 * level(1, 1.4));
  expect(level(9.95, 10)).toBeLessThan(0.02);
});

test("the film with footage exports", async ({ page }) => {
  test.skip(!process.env.RUNE_FILM, "slow; set RUNE_FILM=1");
  test.setTimeout(1_500_000);
  // A slow export should show where it is, and what the browser said when it fails.
  page.on("console", (m) => console.log(new Date().toISOString().slice(11, 19), m.text()));
  await open(page);
  // RUNE_FILM=4:8 exports only those seconds.
  const [start, end] = (process.env.RUNE_FILM ?? "").split(":").map(Number);
  const range = end ? { start: start ?? 0, end } : undefined;
  const film = await page.evaluate((r) => window.film.video(1, r), range);
  writeFileSync(`${OUT}/undertow.mp4`, Buffer.from(film.data, "base64"));
  console.log(`exported in ${film.seconds.toFixed(1)} s`);
});
