/** A contact form looks in the editor as visitors will see it. */
import { expect, test } from "./fixtures.ts";
import { canvas, createProject } from "./helpers.ts";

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
