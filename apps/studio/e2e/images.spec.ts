import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, undo, waitSaved } from "./helpers.ts";

const disablePickers = () => {
  const w = window as unknown as { showSaveFilePicker?: unknown; showOpenFilePicker?: unknown };
  w.showSaveFilePicker = undefined;
  w.showOpenFilePicker = undefined;
};

/** A real 240×160 PNG drawn by the browser. */
const png = async (page: import("@playwright/test").Page) =>
  Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 240;
      c.height = 160;
      const g = c.getContext("2d")!;
      g.fillStyle = "#3d5afe";
      g.fillRect(0, 0, 240, 160);
      g.fillStyle = "#ffd166";
      g.beginPath();
      g.arc(150, 80, 56, 0, Math.PI * 2);
      g.fill();
      return c.toDataURL("image/png").split(",")[1]!;
    }),
    "base64",
  );

const loaded = (img: import("@playwright/test").Locator) =>
  img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth);

test("an imported image survives reload and a .rune round trip into a clean browser", async ({
  page,
  browser,
}, testInfo) => {
  await page.addInitScript(disablePickers);
  await createProject(page, "Pictures");
  await insertSection(page, PATTERNS.hero);
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({
    name: "sun.png",
    mimeType: "image/png",
    buffer: await png(page),
  });
  await page.getByRole("button", { name: /^Insert sun/ }).click();

  const frame = canvas(page);
  const img = frame.locator("img");
  await expect(img).toHaveAttribute("src", /^blob:/);
  await expect.poll(() => loaded(img)).toBe(240);

  await img.click();
  await page.getByRole("textbox", { name: "Alt text" }).fill("A sun on blue");
  await expect(img).toHaveAttribute("alt", "A sun on blue");
  // Exact numbers belong to the advanced level.
  await page.getByRole("radio", { name: "Advanced" }).click();
  await img.click();
  await page.getByRole("textbox", { name: "Focal point X" }).fill("20");
  await expect(img).toHaveCSS("object-position", "20% 50%");
  await waitSaved(page);

  await page.reload();
  await expect.poll(() => loaded(img)).toBe(240);
  await page.screenshot({ path: testInfo.outputPath("image.png") });

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export .rune" }).click();
  const file = testInfo.outputPath("pictures.rune");
  await (await download).saveAs(file);

  const context = await browser.newContext();
  const fresh = await context.newPage();
  await fresh.addInitScript(disablePickers);
  await fresh.goto("/");
  const open = fresh.waitForEvent("filechooser");
  await fresh.getByRole("button", { name: "More", exact: true }).click();
  await fresh.getByRole("menuitem", { name: "Import .rune" }).click();
  await (await open).setFiles(file);
  const freshImg = canvas(fresh).locator("img");
  await expect.poll(() => loaded(freshImg)).toBe(240);
  await expect(freshImg).toHaveAttribute("alt", "A sun on blue");
  await context.close();
});

test("an image can be dropped onto the canvas and pasted, each as one undo step", async ({
  page,
}) => {
  await createProject(page, "Drop");
  await insertSection(page, PATTERNS.hero);
  const bytes = [...(await png(page))];
  const frame = canvas(page);
  const send = (kind: "drop" | "paste") =>
    frame.locator("h1").evaluate(
      (el, { bytes, kind }) => {
        const data = new DataTransfer();
        data.items.add(new File([new Uint8Array(bytes)], `${kind}.png`, { type: "image/png" }));
        const box = el.getBoundingClientRect();
        const at = { clientX: box.x + 5, clientY: box.y + 5, bubbles: true, cancelable: true };
        if (kind === "drop") {
          el.dispatchEvent(new DragEvent("dragover", { ...at, dataTransfer: data }));
          el.dispatchEvent(new DragEvent("drop", { ...at, dataTransfer: data }));
        } else {
          const paste = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
          // Firefox leaves the data out of a paste that a script makes; a real one has it.
          Object.defineProperty(paste, "clipboardData", { value: data });
          el.dispatchEvent(paste);
        }
      },
      { bytes, kind },
    );
  await send("drop");
  await expect(frame.locator("img")).toHaveCount(1);
  await send("paste");
  await expect(frame.locator("img")).toHaveCount(2);
  await undo(page);
  await expect(frame.locator("img")).toHaveCount(1);
  await undo(page);
  await expect(frame.locator("img")).toHaveCount(0);
});
