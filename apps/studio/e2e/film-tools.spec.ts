import { fileURLToPath } from "node:url";
import type { Page, TestInfo } from "@playwright/test";
import { openFilm, threeClips } from "./film-helpers.ts";
import { expect, test } from "./fixtures.ts";

/** Looks, scopes, sound effects, recording, speeds, formulas, proxies and tracking by hand. */

test.use({
  launchOptions: {
    args: [
      "--enable-gpu",
      "--ignore-gpu-blocklist",
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--disable-audio-output",
    ],
  },
});

const again = (page: Page) =>
  page.getByRole("region", { name: "Compositions" }).getByRole("button").nth(1).click();

/** The screen in both themes at two widths, to be looked at. */
async function looks(page: Page, info: TestInfo, name: string) {
  for (const theme of ["light", "dark"]) {
    await page.evaluate((v) => {
      document.documentElement.dataset.theme = v;
    }, theme);
    for (const width of [1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(500);
      await page.screenshot({ path: info.outputPath(`${name}-${theme}-${width}.png`) });
    }
  }
}

test("a look on a clip and the scopes over the picture", async ({ page }, info) => {
  await openFilm(page, threeClips);
  await page.getByTestId("bar-A").click();
  await page.getByRole("button", { name: "Add effect" }).click();
  await page.getByRole("searchbox", { name: "Search effects" }).fill("look");
  await page.getByRole("option", { name: "Look", exact: true }).click();
  await page.getByRole("button", { name: /^Look: / }).click();
  await page.getByRole("listbox", { name: "Looks" }).getByRole("option").nth(3).click();
  await page.keyboard.press("Escape");
  const chosen = page.getByRole("button", { name: /^Look: (?!None)/ });
  await expect(chosen).toBeVisible();
  const name = await chosen.getAttribute("aria-label");
  await page.getByRole("button", { name: "Scopes", exact: true }).click();
  const scopes = page.getByRole("region", { name: "Scopes" });
  await expect(scopes).toBeVisible();
  // Something has been counted and drawn.
  await expect
    .poll(() =>
      scopes
        .locator("canvas")
        .first()
        .evaluate((c: HTMLCanvasElement) => {
          const d = c.getContext("2d")?.getImageData(0, 0, c.width, c.height).data ?? [];
          return new Set(Array.from(d)).size;
        }),
    )
    .toBeGreaterThan(2);
  await looks(page, info, "look-scopes");
  await page.reload();
  await again(page);
  await page.getByTestId("bar-A").click();
  await expect(page.getByRole("button", { name: name as string })).toBeVisible();
});

test("speeds and a formula", async ({ page }, info) => {
  await openFilm(
    page,
    (comp, ids) =>
      threeClips(comp, ids).map((l) => ({
        ...l,
        transform: {
          ...l.transform,
          rotation: {
            v: 0,
            keys: [
              { t: 0.5, v: 0, out: [0.33, 0] },
              { t: 2, v: 90, in: [0.67, 1], out: [0.33, 0] },
              { t: 3.5, v: 45, in: [0.67, 1] },
            ],
          },
        },
      })) as never,
  );
  await page.getByTestId("bar-A").click();
  await page.getByRole("button", { name: "Curve editor" }).click();
  await page.getByRole("radio", { name: "Speed" }).click();
  const knob = page.getByTestId("speed-out-0").first();
  await knob.click();
  const speed = page.getByRole("textbox", { name: "Outgoing speed" });
  await expect(speed).toHaveValue("0/s");
  await speed.fill("60");
  await speed.press("Enter");
  await expect(speed).toHaveValue("60/s");
  await looks(page, info, "speed");
  await page.getByRole("button", { name: "Curve editor" }).click();

  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("button", { name: "Position formula" }).click();
  const formula = inspector.getByRole("textbox", { name: "Position formula" });
  await expect(formula).toHaveValue(/wiggle/);
  await formula.fill("value + [time * 10, ");
  await expect(inspector.getByText(/missing/)).toBeVisible();
  await formula.fill("value + [time * 10, 0]");
  await formula.press("Enter");
  await looks(page, info, "formula");
  await page.reload();
  await again(page);
  await page.getByTestId("bar-A").click();
  await expect(formula).toHaveValue("value + [time * 10, 0]");
  await inspector.getByRole("button", { name: "Turn Position formula into keyframes" }).click();
  await expect(formula).toHaveCount(0);
});

test("a voice is recorded onto the timeline and treated", async ({ page, context }, info) => {
  await context.grantPermissions(["microphone"]);
  await openFilm(page, threeClips);
  await page.getByRole("button", { name: "Record voice" }).click();
  const stop = page.getByRole("button", { name: "Stop recording" });
  await expect(stop).toBeVisible();
  await page.waitForTimeout(2500);
  await stop.click();
  await expect(page.locator(".tl-wave")).toHaveCount(1);
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("button", { name: "Set for a voice" }).click();
  await expect(inspector.getByRole("img", { name: "Equaliser curve" })).toBeVisible();
  await inspector.getByRole("img", { name: "Equaliser curve" }).scrollIntoViewIfNeeded();
  await looks(page, info, "voice");
  await page.reload();
  await again(page);
  await expect(page.locator(".tl-wave")).toHaveCount(1);
});

test("footage that can be seen through gets no proxy", async ({ page }) => {
  await openFilm(page, (comp, ids) => threeClips(comp, ids).slice(0, 1));
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "Footage…" }).click();
  // A second of a red square on nothing, recorded by Chromium. A busy page records no pictures at all.
  await page
    .getByLabel("Footage file")
    .setInputFiles(fileURLToPath(new URL("./files/glass.webm", import.meta.url)));
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("button", { name: "Make", exact: true }).click();
  await expect(
    inspector.getByText("Footage with transparency is always shown as it is"),
  ).toBeVisible({ timeout: 30_000 });
});

test("footage: a proxy is made and deleted, a point is tracked", async ({ page }, info) => {
  test.setTimeout(180_000);
  await openFilm(page, (comp, ids) => threeClips(comp, ids).slice(0, 1));
  const file = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext("2d", { alpha: false })!;
    const mp4 = "video/mp4;codecs=avc1.42E01F";
    const webm = "video/webm;codecs=vp8";
    const record = async (type: string) => {
      const recorder = new MediaRecorder(canvas.captureStream(25), {
        mimeType: type,
        videoBitsPerSecond: 6e6,
      });
      const parts: Blob[] = [];
      recorder.ondataavailable = (e) => parts.push(e.data);
      const began = performance.now();
      const over = new Promise((done) => {
        recorder.onstop = done;
      });
      const draw = () => {
        const t = (performance.now() - began) / 1000;
        ctx.fillStyle = "#567";
        ctx.fillRect(0, 0, 640, 360);
        const [x, y] = [320 + 60 * Math.sin(t), 180];
        ctx.fillStyle = "#fff";
        ctx.fillRect(x - 20, y - 20, 20, 20);
        ctx.fillRect(x, y, 20, 20);
        ctx.fillStyle = "#c33";
        ctx.fillRect(x, y - 20, 20, 20);
        ctx.fillStyle = "#111";
        ctx.fillRect(x - 20, y, 20, 20);
        if (t < 2.5) requestAnimationFrame(draw);
        else recorder.stop();
      };
      recorder.start();
      draw();
      await over;
      return new Blob(parts);
    };
    // Some machines say they write MP4 and then write nothing.
    let type = MediaRecorder.isTypeSupported(mp4) ? mp4 : webm;
    let film = await record(type);
    if (film.size === 0 && type === mp4) {
      type = webm;
      film = await record(type);
    }
    const bytes = new Uint8Array(await film.arrayBuffer());
    let text = "";
    for (const b of bytes) text += String.fromCharCode(b);
    return { text: btoa(text), mp4: type === mp4 };
  });
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "Footage…" }).click();
  await page.getByLabel("Footage file").setInputFiles({
    name: file.mp4 ? "Walk.mp4" : "Walk.webm",
    mimeType: file.mp4 ? "video/mp4" : "video/webm",
    buffer: Buffer.from(file.text, "base64"),
  });
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("button", { name: "Make", exact: true }).click();
  await expect(inspector.getByRole("button", { name: "Delete", exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await inspector.getByRole("button", { name: "Pick a point" }).click();
  await expect(page.getByTestId("track-point")).toBeVisible();
  await looks(page, info, "track");
  await inspector.getByRole("button", { name: "Track", exact: true }).click();
  await expect(page.getByTestId("bar-Track")).toBeVisible({ timeout: 60_000 });
  await looks(page, info, "tracked");
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("bar-Track")).toHaveCount(0);
});
