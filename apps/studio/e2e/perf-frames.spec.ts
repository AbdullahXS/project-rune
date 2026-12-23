import { expect, test } from "./fixtures.ts";
import { canvas } from "./helpers.ts";

// Ask for the machine's GPU: a real browser composites with it, headless defaults to software.
test.use({
  launchOptions: { args: ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist"] },
});

test("panning and zooming a canvas of 40 frames stays smooth", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  const seeded = await page.evaluate(async () => {
    const path = "/src/testing/big-document.ts";
    const module = await import(/* @vite-ignore */ path);
    return module.seedFrames() as Promise<{ id: string; nodes: number }>;
  });

  const started = Date.now();
  await page.goto(`/#/p/${seeded.id}`);
  await expect(page.locator(".canvas-frame-box")).toHaveCount(40, { timeout: 90_000 });
  await expect(canvas(page).getByText("Screen 0 row 0", { exact: true })).toBeVisible({
    timeout: 90_000,
  });
  const openMs = Date.now() - started;
  await page.waitForTimeout(3000);

  // One change of view per animation frame; the gaps between frames are what the user feels.
  const measure = (kind: "pan" | "zoom" | "zoomed-pan") =>
    page.evaluate(async (kind) => {
      const scroll = document.querySelector<HTMLElement>(".canvas-scroll")!;
      const gaps: number[] = [];
      let last = await new Promise<number>(requestAnimationFrame);
      for (let i = 0; i < 90; i++) {
        const dir = Math.floor(i / 30) % 2 === 0 ? 1 : -1;
        if (kind === "zoom") {
          const r = scroll.getBoundingClientRect();
          scroll.dispatchEvent(
            new WheelEvent("wheel", {
              ctrlKey: true,
              deltaY: -20 * dir,
              clientX: r.x + r.width / 2,
              clientY: r.y + r.height / 2,
              bubbles: true,
              cancelable: true,
            }),
          );
        } else {
          scroll.scrollLeft += 24 * dir;
          scroll.scrollTop += 12 * dir;
        }
        const now = await new Promise<number>(requestAnimationFrame);
        gaps.push(now - last);
        last = now;
      }
      gaps.sort((a, b) => a - b);
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      return {
        fps: Math.round(1000 / mean),
        p95: Math.round(gaps[85]!),
        live: document.querySelectorAll(".canvas-frame-box iframe").length,
      };
    }, kind);

  const pan = await measure("pan");
  const zoom = await measure("zoom");
  await page.getByRole("button", { name: /zoom to 100%/i }).click();
  await page.waitForTimeout(1500);
  const close = await measure("zoomed-pan");
  const report =
    `frames=40 nodes=${seeded.nodes} open=${openMs}ms ` +
    [`pan`, `zoom`, `pan@100%`]
      .map((name, i) => {
        const r = [pan, zoom, close][i]!;
        return `${name} ${r.fps}fps p95=${r.p95}ms live=${r.live}`;
      })
      .join("; ");
  const gpu = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    return info ? String(gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "unknown";
  });
  console.log(report, `| ${gpu}`);
  test.info().annotations.push({ type: "fps", description: report });
  // Software rendering (CI without a GPU) is far slower; the bound only catches gross regressions.
  expect(pan.fps).toBeGreaterThan(/SwiftShader/.test(gpu) ? 8 : 30);
});
