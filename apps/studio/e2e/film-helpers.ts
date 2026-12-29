import type { Page } from "@playwright/test";
import {
  type Composition,
  commit,
  createComposition,
  createDocument,
  createLayer,
  type Layer,
  type Operation,
  sequentialIds,
} from "@rune/document";
import { packRune } from "../src/features/rune-file.ts";
import { expect } from "./fixtures.ts";

/** Ready-made films, opened from a file as a person would. */

type Make = (comp: Composition, ids: ReturnType<typeof sequentialIds>) => Layer[];

export async function openFilm(page: Page, make: Make, set: Partial<Composition> = {}) {
  const ids = sequentialIds();
  const comp = createComposition({ name: "Film", duration: 12, fps: 25, ids, ...set });
  const ops = [
    { type: "composition.add", params: { composition: comp } },
    { type: "layer.add", params: { compositionId: comp.id, layers: make(comp, ids) } },
  ] as Operation[];
  const made = commit(createDocument({ name: "Film", ids }), ops, { actor: "user" });
  if (!made.ok) throw new Error(made.error.message);
  await page.goto("/");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import .rune" }).click();
  await (await chooser).setFiles({
    name: "Film.rune",
    mimeType: "application/zip",
    buffer: Buffer.from(await (await packRune(made.doc)).arrayBuffer()),
  });
  await page.getByRole("region", { name: "Compositions" }).getByRole("button").nth(1).click();
  // The first visit waits for the development server to put the film editor together.
  await expect(page.getByRole("region", { name: "Timeline" })).toBeVisible({ timeout: 60_000 });
}

const colours = ["#c0392b", "#2980b9", "#27ae60"];
/** Red, blue and green, four seconds each, end to end. */
export const threeClips: Make = (comp, ids) =>
  ["A", "B", "C"].map(
    (name, i) =>
      createLayer(comp, "shape", {
        name,
        ids,
        start: i * 4,
        end: i * 4 + 4,
        props: {
          size: { v: [comp.width, comp.height] },
          fill: { v: colours[i] as string },
        },
      }) as Layer,
  );
