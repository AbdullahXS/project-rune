/** The acceptance film: stills to look at and, with RUNE_FILM=1, the whole video. */
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { haloFilm } from "../samples/halo.ts";

const only = process.env.RUNE_AT?.split(",").map(Number);
const TIMES = only ?? [
  0.7, 1.3, 1.55, 2, 2.2, 2.35, 2.7, 3, 3.3, 3.75, 4.2, 4.6, 5.1, 5.6, 6.5, 7.15, 7.6, 8.1, 8.9,
];

test("the sample film renders", async ({ page }) => {
  mkdirSync("test-results/halo", { recursive: true });
  const { doc, id } = haloFilm();
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.harness));
  const missing = await page.evaluate(([d, i]) => window.harness.load(d, i), [doc, id] as const);
  expect(missing.missing).toEqual([]);
  for (const time of TIMES) {
    const png = await page.evaluate(([d, i, t]) => window.harness.png(d, i, t, { scale: 0.5 }), [
      doc,
      id,
      time,
    ] as const);
    writeFileSync(`test-results/halo/${time.toFixed(2)}.png`, Buffer.from(png, "base64"));
  }
});

test("the sample film exports", async ({ page }) => {
  test.skip(!process.env.RUNE_FILM, "slow; set RUNE_FILM=1");
  test.setTimeout(900_000);
  const { doc, id } = haloFilm();
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.harness));
  const film = await page.evaluate(([d, i]) => window.harness.film(d, i, "mp4-h264"), [
    doc,
    id,
  ] as const);
  writeFileSync("test-results/halo/halo.mp4", Buffer.from(film.data, "base64"));
  console.log(`exported in ${film.seconds.toFixed(1)} s`);
});
