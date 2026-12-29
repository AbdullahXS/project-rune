/** What a track writes into its entry file shows up in the running app (src/entries/types.ts). */
import type { Page } from "@playwright/test";
import { openFilm, threeClips } from "./film-helpers.ts";
import { BUILT, expect, test } from "./fixtures.ts";
import { createProject } from "./helpers.ts";

const SHOTS = "../../.tmp/entries";

test.skip(BUILT, "imports Rune's source files");

/** Adds to an entry file as its track would. The next screen that is drawn reads it. */
const addEntries = (page: Page) =>
  page.evaluate(async () => {
    const path = (name: string) => `/src/${name}`;
    const { addEntry } = await import(/* @vite-ignore */ path("entries/testing.ts"));
    const { editorExtensions } = await import(/* @vite-ignore */ path("editor/extensions.ts"));
    const { icon } = editorExtensions.panels[0];
    addEntry("assets", {
      start: [
        { id: "t-mine", label: "My assets", icon, Dialog: () => "Everything of mine" },
        { id: "t-all", label: "Back up projects", icon, small: true, run() {} },
      ],
      settings: [{ id: "t-back", title: "Backup", Component: () => "Every evening" }],
      commands: [
        {
          id: "t-hand",
          label: "Hand over",
          icon,
          menu: "file",
          run: (store: { getState(): { openPanel(id: string): void } }) =>
            store.getState().openPanel("t-panel"),
        },
      ],
      panels: [{ id: "t-panel", title: "Hand over", icon, Component: () => "Everything in one" }],
      newProject: [{ id: "t-own", label: "From my templates", icon, Component: () => "Mine" }],
      insert: [{ id: "t-lib", label: "Mine", Component: () => "My own parts" }],
      marks: [
        {
          id: "t-notes",
          watch(_film: unknown, show: (marks: unknown[]) => void) {
            show([
              { id: "1", start: 1, label: "Louder here" },
              { id: "2", start: 2, end: 3.5, label: "Too long" },
            ]);
            return () => {};
          },
        },
      ],
    });
  });

test("entries stand on the start page, in settings, in New project and in the editor", async ({
  page,
}) => {
  await createProject(page, "Entries");
  await addEntries(page);
  await page.getByRole("menuitem", { name: "File" }).click();
  const command = page.getByRole("menuitem", { name: "Hand over" });
  await expect(command).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/menu.png` });
  await command.click();
  await expect(page.getByRole("complementary", { name: "Hand over" })).toContainText(
    "Everything in one",
  );
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Insert", exact: true }).click();
  await page.getByRole("button", { name: "Mine", exact: true }).click();
  await expect(page.getByText("My own parts")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/insert.png` });
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Back to projects" }).click();
  const beside = page.getByRole("navigation").getByRole("button", { name: "My assets" });
  await expect(beside).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/home.png` });
  await page.getByRole("button", { name: /theme/i }).click();
  await page.screenshot({ path: `${SHOTS}/home-other-theme.png` });
  await page.getByRole("button", { name: "New project" }).click();
  await expect(page.getByRole("button", { name: "From my templates" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/new-project.png` });
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(beside).toHaveCount(0);
  await page.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem", { name: "My assets" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Back up projects" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/home-390.png` });
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await expect(page.getByRole("region", { name: "Backup" })).toContainText("Every evening");
  await page.getByRole("region", { name: "Backup" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/settings-390.png` });
});

test("marks stand on the ruler of a film and lead to their time", async ({ page }) => {
  await openFilm(page, threeClips);
  await addEntries(page);
  // Opened anew, the film asks for its marks.
  await page.getByRole("button", { name: "Back to projects" }).click();
  await page.locator(".project-open", { hasText: "Film" }).click();
  await page.getByRole("region", { name: "Compositions" }).getByRole("button").nth(1).click();
  const mark = page.getByRole("button", { name: "Louder here" });
  await expect(mark).toBeVisible();
  await mark.click();
  await expect(page.getByRole("textbox", { name: "Current time" })).toHaveValue(/00:01/);
  await page.screenshot({ path: `${SHOTS}/film.png` });
});
