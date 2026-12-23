import { expect, test } from "./fixtures.ts";
import { canvas } from "./helpers.ts";

/** Measured on the production-like dev server; the bound is generous so slow machines pass. */
test("editing one node of a 2,000-node page stays responsive", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  const seeded = await page.evaluate(async () => {
    const path = "/src/testing/big-document.ts";
    const module = await import(/* @vite-ignore */ path);
    return module.seedBigProject() as Promise<{ id: string; nodes: number }>;
  });
  expect(seeded.nodes).toBeGreaterThanOrEqual(2000);

  const started = Date.now();
  await page.goto(`/#/p/${seeded.id}`);
  const first = canvas(page).getByText("Row 0.0", { exact: true });
  await expect(first).toBeVisible({ timeout: 60_000 });
  const openMs = Date.now() - started;
  await first.click();
  await expect(page.getByRole("textbox", { name: "Text", exact: true })).toHaveValue("Row 0.0");

  // Keystroke to painted canvas, timed inside the page.
  const samples = await page.evaluate(async () => {
    const field = document.querySelector<HTMLTextAreaElement>(".panel-right textarea")!;
    const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Page preview"]')!;
    const target = frame.contentDocument!.querySelector("section > p")!;
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    const out: number[] = [];
    for (let i = 0; i < 20; i++) {
      const text = `Edited ${i}`;
      const t0 = performance.now();
      set.call(field, text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
      while (target.textContent !== text) await new Promise(requestAnimationFrame);
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      out.push(performance.now() - t0);
    }
    return out;
  });
  samples.sort((a, b) => a - b);
  const median = samples[10]!;
  const p95 = samples[18]!;
  const report = `nodes=${seeded.nodes} open=${openMs}ms edit median=${median.toFixed(0)}ms p95=${p95.toFixed(0)}ms`;
  console.log(report);
  test.info().annotations.push({ type: "latency", description: report });
  expect(median).toBeLessThan(500);
});
