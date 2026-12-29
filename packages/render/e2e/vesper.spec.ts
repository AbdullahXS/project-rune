/** The 3D film: stills and, with RUNE_FILM=1, the whole video. */
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { VesperHarness } from "../harness/vesper.ts";
import { faults } from "./scene.ts";

declare global {
  interface Window {
    vesper: VesperHarness;
  }
}

const OUT = "test-results/vesper";
const TIMES = process.env.RUNE_AT?.split(",").map(Number) ?? [
  0.2, 1.2, 2.5, 2.9, 4, 5.3, 5.6, 6.3, 6.9, 7.6, 8.8,
];
// Without a graphics chip 32 renders of one still take a minute.
const SAMPLES = Number(process.env.RUNE_SAMPLES ?? (process.env.CI ? 8 : 32));

test.beforeEach(async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  await page.goto("/vesper.html");
  await page.waitForFunction(() => Boolean(window.vesper));
});

test("the 3D film renders, and a frame does not depend on the ones before", async ({ page }) => {
  test.setTimeout(400_000);
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const first = await page.evaluate(() => window.vesper.still(6.3, 0.25, 8));
  for (const time of TIMES) {
    const png = await page.evaluate(([t, n]) => window.vesper.still(t, 0.5, n), [
      time,
      SAMPLES,
    ] as const);
    writeFileSync(`${OUT}/${time.toFixed(2)}.png`, Buffer.from(png, "base64"));
  }
  expect(await page.evaluate(() => window.vesper.still(6.3, 0.25, 8))).toBe(first);
  expect(faults(errors, /shader|WebGL|GL_/i)).toEqual([]);
});

test("the 3D film exports", async ({ page }) => {
  test.skip(!process.env.RUNE_FILM, "slow; set RUNE_FILM=1");
  test.setTimeout(3_000_000);
  page.on("console", (m) => console.log(new Date().toISOString().slice(11, 19), m.text()));
  const film = await page.evaluate(() => window.vesper.video(1, "standard"));
  writeFileSync(`${OUT}/vesper.mp4`, Buffer.from(film.data, "base64"));
  console.log(`exported in ${film.seconds.toFixed(1)} s`);
});
