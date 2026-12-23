import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

test("the editor works with AI absent and talks only to the dev server and Google Fonts", async ({
  page,
  baseURL,
  traffic,
}) => {
  // ADR-0015: no AI configuration at all in this run.
  for (const key of Object.keys(process.env)) {
    expect(key, "AI credential in the test environment").not.toMatch(
      /^(ANTHROPIC|OPENAI|GEMINI|MISTRAL|COHERE)_/i,
    );
  }

  await createProject(page, "Offline-ish");
  for (const name of Object.values(PATTERNS)) await insertSection(page, name);
  await expect(canvas(page).locator("body > *")).toHaveCount(6);
  await waitSaved(page);
  await page.reload();
  await expect(canvas(page).locator("body > *")).toHaveCount(6);
  await page.getByRole("button", { name: "Back to projects" }).click();
  await expect(page.getByRole("button", { name: /Open|Offline-ish/ }).first()).toBeVisible();

  expect(traffic.urls.length).toBeGreaterThan(0);
  expect(traffic.foreign(baseURL ?? "")).toEqual([]);
  const own = new URL(page.url()).hostname;
  for (const u of traffic.urls) {
    const { hostname } = new URL(u);
    expect([own, "fonts.googleapis.com", "fonts.gstatic.com"]).toContain(hostname);
  }
});
