/**
 * Starts the built Windows app and proves it shows Rune, then makes a project, restarts and finds it again,
 * opens a `.rune` file the way Explorer does (app closed, and app already open) and repairs a damaged project.
 *
 *   pnpm --filter @rune/desktop check:app            (after desktop:build)
 *
 * It uses the app's real folder, so it refuses to run once that folder holds a library.
 * With --look it only opens the app and takes a picture, which is safe at any time.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createApp, data, exe, expect, root } from "./app-window.mjs";

const { createDocument } = await import("../../../packages/document/src/index.ts");
const { packRune } = await import("../../studio/src/features/rune-file.ts");
const work = join(root, ".tmp/desktop-check");
const library = join(data, "library");
const look = process.argv.includes("--look");

if (!look && existsSync(library)) {
  console.error(`${library} exists. This check only runs where Rune has no projects; use --look.`);
  process.exit(1);
}
const hadData = existsSync(data);
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

const { open, errors, environment } = createApp(exe, work);

let current;
try {
  current = await open();
  const { page } = current;
  await page.screenshot({ path: join(work, "1-projects.png") });
  if (!look) {
    await page
      .getByRole("button", { name: /^New project/ })
      .first()
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Name" }).fill("Desktop check");
    await page.screenshot({ path: join(work, "2-new.png") });
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("button", { name: "Insert", exact: true })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
    await page.screenshot({ path: join(work, "3-editor.png") });
    await current.close();

    current = await open();
    const again = current.page;
    if (!/#\/p\//.test(again.url())) {
      await again
        .getByRole("button", { name: /Desktop check/ })
        .first()
        .click();
    }
    await expect(again.locator(".project-title")).toHaveText("Desktop check");
    await again.screenshot({ path: join(work, "4-reopened.png") });
    await current.close();

    const rune = (name) => {
      const file = join(work, `${name}.rune`);
      writeFileSync(file, packRune(createDocument({ name })));
      return file;
    };
    current = await open(rune("From Explorer"));
    const third = current.page;
    await expect(third.locator(".project-title")).toHaveText("From Explorer");
    spawn(exe, [rune("While open")], { env: environment }); // hands over to the running window
    await expect(third.locator(".project-title")).toHaveText("While open");
    console.log("opens .rune files");

    writeFileSync(join(work, "text.rune"), "not a project");
    spawn(exe, [join(work, "text.rune")], { env: environment });
    await expect(third.getByRole("dialog", { name: "File not opened" })).toBeVisible();
    await third.getByRole("button", { name: "Close" }).last().click();
    console.log("refuses a file that is not a project");

    await third.waitForTimeout(500);
    const id = /#\/p\/([\w-]+)/.exec(third.url())[1];
    await current.close();
    const stored = join(
      library,
      "documents",
      `r-${id.replace(/[A-Z]/g, (c) => `=${c.toLowerCase()}`)}.bin`,
    );
    if (!existsSync(stored))
      throw new Error(`No ${stored} in ${readdirSync(join(library, "documents"))}`);
    writeFileSync(stored, '{"half": "a docu');
    current = await open();
    const last = current.page;
    await last.evaluate((p) => {
      location.hash = `#/p/${p}`;
    }, id);
    await last
      .getByRole("button", { name: /last good|Restore|Open/i })
      .first()
      .waitFor();
    await last.screenshot({ path: join(work, "5-damaged.png") });
    await last
      .getByRole("button", { name: /last good|Restore/i })
      .first()
      .click();
    await expect(last.locator(".project-title")).toContainText("While open");
    await last.screenshot({ path: join(work, "6-restored.png") });
    console.log("restores a damaged project");
  }
  if (errors.length) throw new Error(`Errors in the app:\n${errors.join("\n")}`);
  console.log(look ? "PASSED: the app shows Rune" : "PASSED");
} catch (error) {
  await current?.page.screenshot({ path: join(work, "failed.png") }).catch(() => {});
  console.error("FAILED:", error.message, errors);
  process.exitCode = 1;
} finally {
  await current?.close();
  // Only what this run made: neither existed when it started.
  if (!look) rmSync(hadData ? library : data, { recursive: true, force: true });
}
