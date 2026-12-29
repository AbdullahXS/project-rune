import type { Page } from "@playwright/test";
import type { RuneDocument } from "@rune/document";
import { packRune } from "../src/features/rune-file.ts";

/** From the start page: opens a project that a test has made. `files` by their SHA-256. */
export async function importProject(
  page: Page,
  doc: RuneDocument,
  files?: ReadonlyMap<string, Uint8Array>,
) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import .rune" }).click();
  await (await chooser).setFiles({
    name: "Project.rune",
    mimeType: "application/zip",
    buffer: Buffer.from(await (await packRune(doc, files)).arrayBuffer()),
  });
}
