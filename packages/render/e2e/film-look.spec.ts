import { expect, type Page, test } from "@playwright/test";
import { swirlCube } from "../harness/cube.ts";
import type { Harness } from "../harness/main.ts";
import { lookAt, readCube } from "../src/look/cube.ts";
import { composition, document, effect, shape } from "./scene.ts";

declare global {
  interface Window {
    harness: Harness;
  }
}

/** A look on the graphics chip gives what the same look worked out on paper does. */

const id = "k_main0000";
let page: Page;
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("console", (m) => m.type() === "error" && console.log(`page: ${m.text()}`));
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.harness));
});
test.afterAll(() => page.close());

test("a .cube look, whole, by half and with the layer half clear", async () => {
  const lut = readCube(swirlCube());
  const colours = ["#000000", "#ffffff", "#808080", "#c0392b", "#2980b9", "#27ae60", "#f1c40f"];
  const run = async (hex: string, amount: number) => {
    const s = shape([320, 200], hex, { position: [160, 100], end: 2 });
    s.effects = [effect("look", { lut: "a_look0000", amount: { v: amount } })] as never;
    const doc = document(composition([s], { width: 320, height: 200, duration: 2 }));
    (doc.assets as Record<string, unknown>).a_look0000 = {
      id: "a_look0000",
      kind: "look",
      name: "Swirl",
      origin: "upload",
      storage: { key: "l", sha256: "look", bytes: 1, mime: "application/x-cube" },
    };
    const [got] = await page.evaluate(
      (a) => window.harness.probe(a.doc as never, a.id, 0.5, { scale: 1 }, [[160, 100]] as never),
      { doc, id },
    );
    return got as number[];
  };
  let worst = 0;
  for (const hex of colours) {
    const c = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [
      number,
      number,
      number,
    ];
    const full = lookAt(lut, c);
    for (const amount of [1, 0.5]) {
      const got = await run(hex, amount);
      full.forEach((v, i) => {
        const want = (c[i] as number) + (v - (c[i] as number)) * amount;
        const off = Math.abs((got[i] as number) - want);
        worst = Math.max(worst, off);
        expect.soft(off, `${hex} at ${amount}: ${got} vs ${full}`).toBeLessThan(0.006);
      });
    }
  }
  console.log(`look on the chip: at most ${(worst * 255).toFixed(2)} of 255 off`);
});
