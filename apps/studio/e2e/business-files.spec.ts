/** A delivery of everything: slides, a film, the project itself, and files Rune never made. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import {
  commit,
  createComposition,
  createLayer,
  type Layer,
  type Operation,
  type RuneDocument,
} from "@rune/document";
import { CSRF, json, newOwner, photo } from "./business-helpers.ts";
import { houseDesign, PHONE } from "./house-design.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");
test.setTimeout(420_000);
test.use({ actionTimeout: 20_000 });

const run = `d${Date.now().toString(36)}`;

/** Two seconds of one colour, small enough to be made quickly. */
function withFilm(doc: RuneDocument): RuneDocument {
  const comp = createComposition({ name: "Spot", duration: 2, fps: 25, width: 320, height: 180 });
  const layer = createLayer(comp, "shape", {
    name: "Ground",
    end: 2,
    props: { size: { v: [320, 180] }, fill: { v: "#0b6b8f" } },
  }) as Layer;
  const made = commit(
    doc,
    [
      { type: "composition.add", params: { composition: comp } },
      { type: "layer.add", params: { compositionId: comp.id, layers: [layer] } },
    ] as Operation[],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  return made.doc;
}

/** Too large for one request: it goes up in pieces. */
function longSound(): Buffer {
  const rate = 48_000;
  const bytes = 20 * 1024 * 1024;
  const wav = Buffer.alloc(44 + bytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + bytes, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(bytes, 40);
  for (let i = 0; i < bytes / 4; i++)
    wav.writeInt16LE(Math.round(8000 * Math.sin((i * 440 * 2 * Math.PI) / rate)), 44 + i * 4);
  return wav;
}

test("slides, a film, the project and own files reach the client as they are", async ({
  page,
  browser,
}) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, "showSaveFilePicker"));
  const dialog = page.getByRole("dialog");
  const { org, api } = await newOwner(page, `dee-${run}@example.com`, "Dee Files", "Studio East");
  const post = <T>(url: string, data: object) =>
    json<T>(page.request.post(url, { headers: CSRF, data }));
  const workspace = await post<{ id: string }>(`${api}/workspaces`, { name: "Juniper Homes" });
  const project = await post<{ id: string }>(`${api}/projects`, {
    name: "Open house",
    workspace_id: workspace.id,
  });
  const change = async (edit: (doc: RuneDocument) => RuneDocument) => {
    const url = `/api/projects/${project.id}`;
    const now = await json<{ revision: number; document: RuneDocument }>(page.request.get(url));
    await json(
      page.request.put(`${url}/document`, {
        headers: CSRF,
        data: { base_revision: now.revision, document: edit(now.document) },
      }),
    );
  };
  await change((doc) => withFilm({ ...houseDesign(), id: doc.id }));

  await page.goto(`${org}/deliveries`);
  await page.getByRole("button", { name: "New delivery" }).click();
  await dialog.getByRole("textbox", { name: "Title" }).fill("Campaign");
  await dialog.getByRole("button", { name: "Create delivery" }).click();

  // Made by Rune: three pages in one file, a film, and the project itself.
  await page.getByRole("combobox", { name: "Project" }).selectOption({ label: "Open house" });
  const format = page.getByRole("combobox", { name: "Format" });
  const files = (n: number) => page.getByRole("heading", { name: `Files (${n})` });
  await format.selectOption("pptx");
  await expect(page.getByText("1 file", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(files(1)).toBeVisible({ timeout: 90_000 });
  await format.selectOption("film");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(files(2)).toBeVisible({ timeout: 120_000 });
  await format.selectOption("rune");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(files(3)).toBeVisible({ timeout: 90_000 });

  // From this computer: one that is large, one with an unusual kind, one that is not accepted.
  await page.getByRole("radio", { name: "From this computer" }).click();
  const sound = longSound();
  await page.getByLabel("Files from this computer").setInputFiles([
    { name: "Interview.wav", mimeType: "audio/wav", buffer: sound },
    { name: "Prices.csv", mimeType: "text/csv", buffer: Buffer.from("size,price\nA4,12\n") },
    { name: "Setup.exe", mimeType: "application/x-msdownload", buffer: Buffer.from("MZ\0\0\x01") },
  ]);
  await expect(files(5)).toBeVisible({ timeout: 120_000 });
  await expect(page.getByText(/^Setup\.exe: /)).toBeVisible();
  // A phone says where a photo was taken. That stays here unless the sender keeps it.
  const place = Buffer.from("+52.5200+013.4050/");
  const plain = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(600, 400);
    const blob = await (canvas.getContext("2d"), canvas).convertToBlob({ type: "image/jpeg" });
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  const taken = Buffer.from([
    ...[0xff, 0xd8, 0xff, 0xe1, 0, place.length + 18],
    ...Buffer.from("Exif\0\0MM\0*\0\0\0\b\0\0"),
    ...place,
    ...plain.slice(2),
  ]);
  const snap = { name: "Garden.jpg", mimeType: "image/jpeg", buffer: taken };
  const scan = Buffer.from("II*\0\x08\0\0\0\0\0\0\0\0\0");
  await page
    .getByLabel("Files from this computer")
    .setInputFiles([snap, { name: "Scan.tif", mimeType: "image/tiff", buffer: scan }]);
  await expect(files(6)).toBeVisible({ timeout: 60_000 });
  const notes = page.getByRole("region", { name: "Camera notes" });
  await expect(notes.getByText("Scan.tif")).toBeVisible();
  await photo(page, "delivery-camera-notes");
  await notes.getByRole("button", { name: "Leave out" }).click();
  await expect(notes).toBeHidden();
  await photo(page, "delivery-everything");

  await page.getByRole("button", { name: "Mark ready" }).click();
  await page.getByRole("button", { name: "Send…" }).click();
  await dialog.getByRole("textbox", { name: "Why send it" }).fill("Agreed on the phone");
  await dialog.getByRole("textbox", { name: "Recipients" }).fill("Sam Field <sam@example.com>");
  await dialog.getByRole("button", { name: "Send unapproved work" }).click();
  const link = await dialog.getByRole("textbox", { name: /^Link for/ }).inputValue();
  await dialog.getByRole("button", { name: "Done" }).click();

  // The client looks before downloading, on a phone, and gets the same bytes.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const visitor = await phone.newPage();
  await visitor.goto(link);
  for (const kind of [/\.pptx$/, /\.(mp4|webm)$/, /\.rune$/])
    await expect(visitor.getByRole("button", { name: kind }).first()).toBeVisible();
  await photo(visitor, "delivery-everything-phone");
  await visitor.getByRole("button", { name: /^Look at .*\.pptx$/ }).click();
  const look = visitor.getByRole("dialog");
  await expect(look.getByRole("img")).toBeVisible();
  const shown = await look
    .getByRole("img")
    .evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);
  expect(Math.max(...shown)).toBeGreaterThan(300);
  await photo(visitor, "delivery-look-phone");
  await visitor.keyboard.press("Escape");
  await expect(look).toBeHidden();
  const download = visitor.waitForEvent("download");
  await visitor.getByRole("button", { name: /^Download .*\.wav$/ }).click();
  const got = readFileSync(await (await download).path());
  const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
  expect(hash(got)).toBe(hash(sound));
  const second = visitor.waitForEvent("download");
  await visitor.getByRole("button", { name: /^Download .*\.jpg$/ }).click();
  const clean = readFileSync(await (await second).path());
  expect(clean.includes(place), "the place stays with the sender").toBe(false);
  expect(clean.length).toBeGreaterThan(200);
  const wide = await visitor.evaluate(() => document.documentElement.scrollWidth);
  expect(wide, "nothing runs off the side of a phone").toBeLessThanOrEqual(390);
  await visitor.setViewportSize({ width: 1440, height: 900 });
  await photo(visitor, "delivery-everything-client");
  await phone.close();

  // A new number makes the slides and the project out of date. The film does not show it.
  await change((doc) => {
    const next = structuredClone(doc);
    for (const node of Object.values(next.nodes)) {
      const props = node.props as { text?: string };
      if (props.text) props.text = props.text.replaceAll(PHONE, "020 555 0199");
    }
    return next;
  });
  await page.goto(`${org}/deliveries/outdated`);
  const rows = page.getByRole("row", { name: /Campaign/ });
  await expect(rows.or(page.getByRole("listitem").filter({ hasText: "→" }))).not.toHaveCount(0);
  const outdated = await json<{ items: { format: string }[] }>(
    page.request.get(`${api}/deliveries/outdated`),
  );
  expect(outdated.items.map((i) => i.format).sort()).toEqual(["pptx", "rune"]);
});
