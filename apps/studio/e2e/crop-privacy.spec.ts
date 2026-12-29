/**
 * What is cut off a picture is private, and so is where it was taken. A photo is cropped, exported
 * in every format, and each file is searched for the hidden half and for the notes of the camera.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { unzipSync, unzlibSync } from "fflate";
import { BUILT, expect, NEEDS_SOURCES, test } from "./fixtures.ts";
import { COPYRIGHT, CROPPED, PLACE, SECRET, UNCROPPED } from "./pdf-designs.ts";
import { exported, halves, isPicture, tiffAsPng } from "./pdf-tools.ts";

const ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url))).replaceAll("\\", "/");

test.describe.configure({ timeout: 240_000 });
test.skip(BUILT, NEEDS_SOURCES);

/** The file and everything packed inside it: archives, streams of a PDF, data addresses. */
function parts(bytes: Buffer, depth = 0): Buffer[] {
  if (depth > 4) return [bytes];
  if (bytes.subarray(0, 4).toString("latin1") === "PK\x03\x04") {
    return Object.values(unzipSync(bytes)).flatMap((f) => parts(Buffer.from(f), depth + 1));
  }
  const text = bytes.toString("latin1");
  const out = [bytes];
  if (text.startsWith("%PDF")) {
    for (const m of text.matchAll(/\/Length (\d+)[^>]*>>\nstream\n/g)) {
      const from = m.index + m[0].length;
      const body = bytes.subarray(from, from + Number(m[1]));
      out.push(m[0] && body[0] === 0x78 ? Buffer.from(unzlibSync(body)) : body);
    }
  }
  for (const m of text.matchAll(/data:image\/[\w+-]+;base64,([\w+/=]+)/g)) {
    out.push(...parts(Buffer.from(m[1]!, "base64"), depth + 1));
  }
  return out;
}

/** Whether pixels of this colour follow one another somewhere, as pictures in a PDF are written. */
function holds(bytes: Buffer, colour: readonly number[]): boolean {
  const runs = [0, 0, 0];
  for (let i = 0; i + 2 < bytes.length; i++) {
    const same = colour.every((v, k) => Math.abs(bytes[i + k]! - v) < 12);
    runs[i % 3] = same ? runs[i % 3]! + 1 : 0;
    if (runs[i % 3] === 12) return true;
  }
  return false;
}
const SHOWN = [27, 153, 139];

const FORMATS = [
  "svg",
  "website",
  "react",
  "email",
  "pptx",
  "pdf",
  "print",
  "png",
  "jpeg",
  "webp",
  "bmp",
  "tiff",
  "contact",
  "icons",
  "sprite",
] as const;

/** Formats that hold the photos as files, so that their notes could come along. */
const FILES: readonly string[] = ["svg", "website", "react", "email", "pptx"];

/** Everything a finished file gives away, found in the same way for each of them. */
async function found(page: Page, format: string, bytes: Buffer) {
  const all = parts(bytes);
  if (format === "tiff") all.push(tiffAsPng(bytes));
  const seen = await halves(page, all.filter(isPicture));
  const has = (what: string | Buffer) => all.some((part) => part.includes(what));
  return {
    camera: has(SECRET.words),
    place: has(PLACE),
    copyright: has(COPYRIGHT),
    hidden: seen.some((s) => s.hidden > 0) || all.some((part) => holds(part, SECRET.colour)),
    shown: seen.some((s) => s.shown > 1000) || all.some((part) => holds(part, SHOWN)),
    upright: seen.some((s) => s.open > 1000 && s.upright),
  };
}

for (const format of FORMATS) {
  test(`${format}: the hidden part of a picture and its notes stay here`, async ({ page }) => {
    // The search finds all of it in the photos, and the hidden half where nothing is cropped.
    const whole = await exported(page, UNCROPPED, { format });
    const photos = Buffer.from(whole.extra!, "base64");
    for (const what of [SECRET.words, PLACE, COPYRIGHT]) expect(photos.includes(what)).toBe(true);
    const control = await found(page, format, Buffer.from(whole.pdf, "base64"));
    expect(control).toMatchObject({ hidden: true, shown: true });

    const made = await exported(page, CROPPED, { format });
    const out = await found(page, format, Buffer.from(made.pdf, "base64"));
    console.log(format, JSON.stringify(out));
    expect(out).toMatchObject({ camera: false, place: false, hidden: false, shown: true });
    // The photo that is not cropped is there, the right way up and with its photographer's name.
    if (FILES.includes(format)) expect(out).toMatchObject({ upright: true, copyright: true });
  });
}

test("Copy as SVG: the hidden part and the place stay here", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/#/none");
  const text = await page.evaluate(
    async ([root, build]) => {
      const load = (path: string) => import(/* @vite-ignore */ `/@fs/${root}/${path}`);
      const document = await load("packages/document/src/index.ts");
      const { getPlatform } = await load("apps/studio/src/platform/index.ts");
      const { createEditorStore } = await load("apps/studio/src/store/editor-store.ts");
      const { copyAsImage } = await load("apps/studio/src/editor/canvas/copy-image.ts");
      const keep = (bytes: Uint8Array, type: string) => getPlatform().blobs.put(bytes, type);
      const make = new Function("tools", `return (async () => { ${build} })()`);
      const doc = await make({ ...document, keep });
      const [section] = doc.nodes[doc.pages[doc.pageOrder[0]].rootId].children;
      const store = createEditorStore({ doc, save: async () => undefined });
      store.getState().select(section);
      window.focus();
      await copyAsImage(store, "svg");
      return navigator.clipboard.readText();
    },
    [ROOT, CROPPED] as const,
  );
  expect(text).toMatch(/^<svg /);
  expect(await found(page, "svg", Buffer.from(text))).toEqual({
    camera: false,
    place: false,
    copyright: true,
    hidden: false,
    shown: true,
    upright: true,
  });
});
