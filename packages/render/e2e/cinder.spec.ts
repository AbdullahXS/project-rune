/** The film of fire, dust and light: stills and, with RUNE_FILM=1, the whole video. */
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { faults } from "./scene.ts";
import type {} from "./vesper.spec.ts";

const OUT = "test-results/cinder";
const TIMES = process.env.RUNE_AT?.split(",").map(Number) ?? [
  0.5, 1.2, 2, 2.8, 3.3, 4, 4.8, 5.4, 6, 7, 8.8,
];

test.beforeEach(async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  await page.goto("/vesper.html?film=cinder");
  await page.waitForFunction(() => Boolean(window.vesper));
});

test("the film renders, and going back in time gives the same frame", async ({ page }) => {
  test.setTimeout(600_000);
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const first = await page.evaluate(() => window.vesper.still(2, 0.25, 8));
  for (const time of TIMES) {
    const png = await page.evaluate((t) => window.vesper.still(t, 0.5, 16), time);
    writeFileSync(`${OUT}/${time.toFixed(2)}.png`, Buffer.from(png, "base64"));
  }
  expect(await page.evaluate(() => window.vesper.still(2, 0.25, 8))).toBe(first);
  expect(faults(errors, /shader|WebGL|GL_/i)).toEqual([]);
});

test("the film exports", async ({ page }) => {
  test.skip(!process.env.RUNE_FILM, "slow; set RUNE_FILM=1");
  test.setTimeout(3_000_000);
  page.on("console", (m) => console.log(new Date().toISOString().slice(11, 19), m.text()));
  const film = await page.evaluate(() => window.vesper.video(1, "standard"));
  writeFileSync(`${OUT}/cinder.mp4`, Buffer.from(film.data, "base64"));
  console.log(`exported in ${film.seconds.toFixed(1)} s`);
});
