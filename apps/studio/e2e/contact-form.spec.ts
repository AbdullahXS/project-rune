/** A contact form looks in the editor as visitors will see it. */
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

// A form sends only from a page that a server publishes, so it is offered where one is in use.
test.beforeEach(({ page }) =>
  page.addInitScript(() => localStorage.setItem("rune.business.org", "o1")),
);

test("a new contact form stands ready: named, one field under the other, wide enough to write in", async ({
  page,
}) => {
  await createProject(page, "Contact");
  await page.getByRole("menuitem", { name: "Insert", exact: true }).click();
  await page.getByRole("menuitem", { name: "Contact form" }).click();
  const form = canvas(page).locator(".rfm");
  const boxes = await form.locator("input, textarea, button").evaluateAll((all) =>
    all.map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );
  expect(boxes).toHaveLength(4);
  for (const [i, box] of boxes.entries()) {
    expect(box.x).toBeCloseTo(boxes[0]!.x, 0);
    if (i > 0) expect(box.y).toBeGreaterThan(boxes[i - 1]!.y + boxes[i - 1]!.height);
    if (i < 3) expect(box.width).toBeGreaterThan(300);
    expect(box.height).toBeGreaterThan(30);
  }
  await expect(page.getByText("Contact form", { exact: true }).first()).toBeVisible();
});

test("what is pasted on a form stands after it, and the project opens again", async ({ page }) => {
  await createProject(page, "Contact");
  await insertSection(page, PATTERNS.hero);
  const words = canvas(page).locator("p").first();
  const text = (await words.textContent()) ?? "";
  await words.click();
  await page.keyboard.press("Control+c");
  await page.getByRole("menuitem", { name: "Insert", exact: true }).click();
  await page.getByRole("menuitem", { name: "Contact form" }).click();
  const form = canvas(page).locator(".rfm");
  await expect(form).toHaveCount(1);
  await page.keyboard.press("Control+v");
  const after = canvas(page).locator("[data-rune-id]:has(.rfm) + p, .rfm[data-rune-id] + p");
  await expect(after).toHaveText(text);
  await waitSaved(page);
  await page.reload();
  await expect(form).toHaveCount(1);
  await expect(after).toHaveText(text);
});
