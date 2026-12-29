/**
 * Letters that cannot stay text in a PDF become a picture of just that part. The picture has to
 * hold all of their ink: it is measured in the font it is drawn in, and letters reach beyond the
 * box a browser gives for them. The ink of the pictures is compared with the whole drawing.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BUILT, expect, NEEDS_SOURCES, test } from "./fixtures.ts";

const ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url))).replaceAll("\\", "/");
const FONT = readFileSync(
  resolve(ROOT, "apps/desktop/src-tauri/fonts/unbounded-d84ca6bdf9.woff2"),
).toString("base64");

test.describe.configure({ timeout: 120_000 });
test.skip(BUILT, NEEDS_SOURCES);

const big = 'font-family="Own Wide" font-size="180"';
const serif = 'font-family="Georgia, serif" font-size="220"';
const LETTERS = {
  "a wide font": `<text x="300" y="400" ${big}>WAVE</text>`,
  italics: `<text x="300" y="400" ${big} font-style="italic">Hf</text>`,
  "a serif in italics": `<text x="300" y="400" ${serif} font-style="italic">fjf</text>`,
  "wide letter spacing": `<text x="300" y="400" ${big} letter-spacing="60">VAT</text>`,
  "tight letter spacing": `<text x="300" y="400" ${big} letter-spacing="-70">VAT</text>`,
  "right to left": `<text x="1100" y="400" ${serif} direction="rtl">שלום</text>`,
  "right to left in italics": `<text x="1100" y="400" ${serif} font-style="italic" direction="rtl">سلام</text>`,
  "marks above and below": `<text x="300" y="450" ${serif}>A\u030a\u030a\u030a\u030ag\u0323\u0323\u0323</text>`,
  "a larger piece inside": `<text x="300" y="450" font-size="20" font-family="Own Wide">a<tspan font-size="240" font-style="italic">f</tspan></text>`,
  "a turned group": `<g transform="translate(500 500) rotate(-30) scale(2)"><text x="0" y="0" font-family="Own Wide" font-size="90" font-style="italic">Hf</text></g>`,
  "an outline": `<text x="300" y="400" ${big} font-style="italic" fill="none" stroke="#000" stroke-width="24">Hf</text>`,
  "a shadow": `<defs><filter id="s" x="-100%" y="-100%" width="300%" height="300%"><feDropShadow dx="0" dy="0" stdDeviation="1" flood-color="#000"/></filter></defs><g filter="url(#s)"><text x="300" y="400" ${big} font-style="italic">Hf</text></g>`,
} as const;

for (const [name, inside] of Object.entries(LETTERS)) {
  test(`${name}: nothing is cut at any side`, async ({ page }) => {
    await page.goto("/#/none");
    const { whole, drawn, edges, pictures } = await page.evaluate(
      async ([root, font, inside]) => {
        const load = (path: string) => import(/* @vite-ignore */ `/@fs/${root}/${path}`);
        const { FontBook } = await load("packages/print/src/index.ts");
        const { vectorise } = await load("apps/studio/src/editor/export/vector.ts");
        const [W, H] = [1500, 800];
        const css = `@font-face{font-family:"Own Wide";src:url(data:font/woff2;base64,${font})}`;
        const svg = (body: string) =>
          `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;
        /** How far ink reaches: left, top, right, bottom. */
        const ink = (g: OffscreenCanvasRenderingContext2D, w: number, h: number) => {
          const { data } = g.getImageData(0, 0, w, h);
          const box = [w, h, -1, -1];
          for (let i = 0; i < w * h; i++) {
            if (data[i * 4 + 3]! < 40) continue;
            const [x, y] = [i % w, Math.floor(i / w)];
            box[0] = Math.min(box[0]!, x);
            box[1] = Math.min(box[1]!, y);
            box[2] = Math.max(box[2]!, x);
            box[3] = Math.max(box[3]!, y);
          }
          return box;
        };
        const image = new Image();
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg(`<style>${css}</style>${inside}`))}`;
        await image.decode();
        const a = new OffscreenCanvas(W, H).getContext("2d")!;
        a.drawImage(image, 0, 0);

        // Without a single font to embed, all text becomes pictures.
        const { items } = await vectorise(svg(inside), {
          book: new FontBook(),
          density: 2,
          fontCss: css,
        });
        const b = new OffscreenCanvas(W, H).getContext("2d")!;
        const edges: number[] = [];
        let pictures = 0;
        // biome-ignore lint/suspicious/noExplicitAny: the items of a page, nested in groups
        const draw = (list: any[]) => {
          for (const item of list) {
            if (item.type === "group") {
              b.save();
              if (item.matrix)
                b.transform(...(item.matrix as [number, number, number, number, number, number]));
              draw(item.items);
              b.restore();
            }
            if (item.type !== "image") continue;
            pictures++;
            const { width, height, data } = item.image.raster;
            const canvas = new OffscreenCanvas(width, height);
            const g = canvas.getContext("2d")!;
            g.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
            const [l, t, r, d] = ink(g, width, height);
            edges.push(l!, t!, width - 1 - r!, height - 1 - d!);
            b.drawImage(canvas, item.x, item.y, item.width, item.height);
          }
        };
        draw(items);
        return { whole: ink(a, W, H), drawn: ink(b, W, H), edges, pictures };
      },
      [ROOT, FONT, inside] as const,
    );
    expect(pictures).toBeGreaterThan(0);
    // The drawing itself has room on all sides, so a cut can only come from the picture.
    expect(Math.min(whole[0]!, whole[1]!, 1499 - whole[2]!, 799 - whole[3]!)).toBeGreaterThan(5);
    expect(Math.min(...edges)).toBeGreaterThan(0);
    for (const i of [0, 1, 2, 3]) {
      expect(Math.abs(drawn[i]! - whole[i]!), `side ${i}: ${drawn} / ${whole}`).toBeLessThan(3);
    }
  });
}
