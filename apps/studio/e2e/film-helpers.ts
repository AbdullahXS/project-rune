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

export type Make = (comp: Composition, ids: ReturnType<typeof sequentialIds>) => Layer[];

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

/** A film as a player sees it: its length, and one place of the picture at some seconds. */
export const watch = (page: Page, file: Buffer, seconds: number[], place = { x: 0.5, y: 0.5 }) =>
  page.evaluate(
    async ({ data, seconds, place }) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const video = document.createElement("video");
      video.muted = true;
      video.src = URL.createObjectURL(new Blob([bytes]));
      // Only a film on the page tells which picture it shows.
      document.body.append(video);
      await new Promise((done, fail) => {
        video.onloadeddata = done;
        video.onerror = () => fail(new Error(video.error?.message));
      });
      const context = new OffscreenCanvas(16, 9).getContext("2d");
      const colours: number[][] = [];
      for (const second of seconds) {
        // "seeked" can come while the picture from before is still the one that is drawn.
        await new Promise<void>((done, fail) => {
          const late = setTimeout(() => fail(new Error(`No picture of second ${second}`)), 20_000);
          const look = (_: number, { mediaTime }: VideoFrameCallbackMetadata) => {
            if (Math.abs(mediaTime - second) > 0.1) return video.requestVideoFrameCallback(look);
            clearTimeout(late);
            done();
          };
          video.requestVideoFrameCallback(look);
          video.currentTime = second;
        });
        context?.drawImage(video, 0, 0, 16, 9);
        const at = [Math.floor(place.x * 16), Math.floor(place.y * 9)] as const;
        colours.push([...(context?.getImageData(...at, 1, 1).data ?? [])].slice(0, 3));
      }
      video.remove();
      return { duration: video.duration, colours };
    },
    { data: file.toString("base64"), seconds, place },
  );
