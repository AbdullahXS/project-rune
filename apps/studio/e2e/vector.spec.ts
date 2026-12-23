import { expect, test } from "./fixtures.ts";
import { canvas, createProject, undo } from "./helpers.ts";

const HOSTILE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" onload="alert(1)">
  <script>alert(2)</script>
  <foreignObject width="10" height="10"><img xmlns="http://www.w3.org/1999/xhtml" src="x" onerror="alert(3)"/></foreignObject>
  <image href="https://evil.example/pixel.png" width="10" height="10"/>
  <a href="javascript:alert(4)"><rect x="10" y="10" width="80" height="80" fill="#ff0000" onclick="alert(5)"/></a>
  <rect x="5" y="5" width="20" height="20" fill="url(https://evil.example/paint.svg#p)"/>
</svg>`;

test("draw with the pen, edit a point, recolour by brand token and undo", async ({ page }) => {
  await createProject(page, "Vector");
  await page.getByRole("tab", { name: "Assets" }).click();
  await page.getByRole("button", { name: "Shapes and icons" }).click();
  await page.getByRole("searchbox", { name: "Search shapes and icons" }).fill("star");
  await page.getByRole("button", { name: "Star shape" }).click();
  await expect(canvas(page).locator(".rv svg")).toBeVisible();

  await canvas(page).locator(".rv").dblclick();
  const editor = page.getByTestId("vector-editor");
  await expect(editor).toBeVisible();
  const surface = editor.getByRole("application");
  const layers = editor.getByRole("region", { name: "Shape layers" }).getByRole("listitem");
  await expect(layers).toHaveCount(1);

  // Pen: three clicks, then Enter.
  await editor.getByRole("radio", { name: "Pen (P)" }).click();
  const box = (await surface.boundingBox())!;
  const at = (dx: number, dy: number) =>
    [box.x + box.width / 2 + dx, box.y + box.height / 2 + dy] as const;
  await page.mouse.click(...at(-120, -60));
  await page.mouse.click(...at(0, -130));
  await page.mouse.click(...at(120, -60));
  await page.keyboard.press("Enter");
  await expect(layers).toHaveCount(2);

  // Edit points: drag the middle one; the path changes in one step.
  await editor.getByRole("radio", { name: "Edit points (A)" }).click();
  const middle = editor.getByRole("button", { name: "Point 2 of 3" });
  await expect(middle).toBeVisible();
  const path = surface.locator('path[d][stroke^="#"]').last();
  const before = await path.getAttribute("d");
  const p = (await middle.boundingBox())!;
  await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
  await page.mouse.down();
  await page.mouse.move(p.x + 40, p.y + 60, { steps: 5 });
  await page.mouse.up();
  await expect(path).not.toHaveAttribute("d", before!);
  const moved = await path.getAttribute("d");
  await page.screenshot({ path: "test-results/vector-light.png" });

  // Keyboard: nudge the focused point, then undo only that.
  await middle.focus();
  await page.keyboard.press("Shift+ArrowUp");
  await expect(path).not.toHaveAttribute("d", moved!);
  await undo(page);
  await expect(path).toHaveAttribute("d", moved!);

  // Escape abandons a drag.
  const q = (await middle.boundingBox())!;
  await page.mouse.move(q.x + q.width / 2, q.y + q.height / 2);
  await page.mouse.down();
  await page.mouse.move(q.x - 50, q.y - 50, { steps: 5 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(path).toHaveAttribute("d", moved!);

  // Recolour every use of the outline colour with another brand token.
  const recolour = editor.getByRole("region", { name: "Recolour" }).getByRole("combobox").first();
  const oldToken = await recolour.inputValue();
  const other = await recolour
    .locator("option")
    .evaluateAll(
      (options, current) =>
        (options as HTMLOptionElement[]).map((o) => o.value).find((v) => v && v !== current),
      oldToken,
    );
  const colour = await path.getAttribute("stroke");
  await recolour.selectOption(other!);
  await expect(path).not.toHaveAttribute("stroke", colour!);
  await undo(page);
  await expect(path).toHaveAttribute("stroke", colour!);

  await page
    .getByRole("button", { name: /Switch to light|Light theme|theme/i })
    .first()
    .click();
  await page.screenshot({ path: "test-results/vector-dark.png" });
  await editor.getByRole("button", { name: "Done" }).click();
  await expect(canvas(page).locator(".rv svg path")).toHaveCount(2);
});

test("a hostile SVG is imported without anything that can run or call out", async ({ page }) => {
  await createProject(page, "Hostile");
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import SVG" }).click();
  await (await chooser).setFiles({
    name: "evil.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(HOSTILE),
  });
  const report = page.getByRole("dialog", { name: "evil.svg was imported with changes" });
  await expect(report).toBeVisible();
  await expect(report.getByRole("listitem").first()).toBeVisible();
  await report.getByRole("button", { name: "OK" }).click();
  const art = canvas(page).locator(".rv");
  await expect(art.locator("rect").first()).toBeVisible();
  const markup = await art.innerHTML();
  expect(markup).not.toMatch(
    /script|onload|onclick|onerror|javascript:|evil\.example|foreignObject/i,
  );
  // The fixture fails the test on any dialog or foreign request.
});
