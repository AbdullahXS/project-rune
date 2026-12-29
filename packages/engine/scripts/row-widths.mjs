/**
 * Asks Chromium how wide the columns of a row become, for `tests/measure.test.ts`:
 *
 *   node packages/engine/scripts/row-widths.mjs
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "../../../apps/studio/node_modules/@playwright/test/index.mjs";

const grow = (flexGrow, more = {}) => ({ width: 10, flexGrow, ...more });
/** Each row is 1000 wide; `gap` lies between its columns. */
const CASES = [
  { name: "two equal columns", gap: 0, columns: [grow(1), grow(1)] },
  { name: "three equal columns with a gap", gap: 20, columns: [grow(1), grow(1), grow(1)] },
  { name: "uneven shares", gap: 24, columns: [grow(1), grow(2), grow(3)] },
  { name: "uneven shares from uneven widths", gap: 0, columns: [grow(2, { width: 300 }), grow(1)] },
  { name: "one that does not grow", gap: 20, columns: [{ width: 200 }, grow(1), grow(1)] },
  { name: "a largest width", gap: 20, columns: [grow(1, { maxWidth: 150 }), grow(1), grow(2)] },
  { name: "a smallest width", gap: 20, columns: [grow(1, { minWidth: 600 }), grow(1), grow(1)] },
  {
    name: "a smallest and a largest width in one row",
    gap: 10,
    columns: [grow(1, { minWidth: 500 }), grow(1, { maxWidth: 120 }), grow(1), grow(2)],
  },
  {
    name: "room left over, all at their largest",
    gap: 0,
    columns: [grow(1, { maxWidth: 200 }), grow(1, { maxWidth: 300 })],
  },
  { name: "shares below one", gap: 0, columns: [grow(0.25), grow(0.25)] },
];

const browser = await chromium.launch({ channel: "chromium" });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const rows = [];
  for (const row of CASES) {
    const css = (s) =>
      Object.entries(s)
        .map(([k, v]) => {
          const name = k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
          return `${name}:${v}${k === "flexGrow" ? "" : "px"}`;
        })
        .join(";");
    await page.setContent(
      `<style>*{margin:0;box-sizing:border-box}</style><div style="display:flex;width:1000px;column-gap:${row.gap}px">${row.columns.map((c) => `<i style="height:20px;${css(c)}"></i>`).join("")}</div>`,
    );
    const widths = await page.$$eval("i", (all) => all.map((e) => e.getBoundingClientRect().width));
    rows.push({ ...row, widths });
  }
  const out = fileURLToPath(new URL("../tests/row-widths.json", import.meta.url));
  writeFileSync(
    out,
    `${JSON.stringify({ browser: `Chromium ${browser.version()}`, rows }, null, 2)}\n`,
  );
  console.log(rows.map((r) => `${r.name}: ${r.widths.join(" ")}`).join("\n"));
} finally {
  await browser.close();
}
