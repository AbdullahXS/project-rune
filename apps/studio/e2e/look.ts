/** Checks one screen against docs/design/interface.md: every size, both themes. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "@playwright/test";

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);
export const WIDTHS = [390, 768, 1024, 1280, 1440, 1920, 2560];

/** Returns what breaks the rules. `fills` names the element that must use the whole window. */
export async function look(
  page: Page,
  name: string,
  { fills, widths = WIDTHS }: { fills?: string; widths?: number[] } = {},
): Promise<string[]> {
  const problems: string[] = [];
  const before = page.viewportSize() ?? { width: 1440, height: 900 };
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  for (const t of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme: t as "dark" | "light" });
    await page.evaluate((v) => {
      document.documentElement.dataset.theme = v;
    }, t);
    // Layout is the same in both themes, so light only needs the two sizes that check colours.
    for (const width of t === "dark"
      ? widths
      : widths.filter((w) => w === 390 || w === 1024 || w === 1440)) {
      await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
      await page.waitForTimeout(150);
      const at = `${name} ${t} ${width}`;
      await page.screenshot({ path: `../../.tmp/look/${name}-${width}-${t}.png` });
      const found = await page.evaluate(
        ({ fills, dark }) => {
          const out = new Set<string>();
          const label = (e: Element) =>
            `${e.tagName.toLowerCase()}.${(e.getAttribute("class") ?? "").split(" ")[0]} "${(e.getAttribute("aria-label") ?? e.textContent ?? "").trim().slice(0, 30)}"`;
          const sideways = document.documentElement.scrollWidth - innerWidth;
          // A screen that failed to load is not a screen that looks right.
          if (
            /This didn't load|stopped working|Something went wrong/.test(document.body.innerText)
          ) {
            out.add("the screen shows an error");
          }
          if (sideways > 1) out.add(`page scrolls sideways by ${sideways}px`);
          const scrolls = (e: Element | null): boolean =>
            e !== null &&
            e !== document.body &&
            (/(auto|scroll)/.test(getComputedStyle(e).overflowX) || scrolls(e.parentElement));
          // The design on the canvas is the customer's; only our own interface is judged.
          const own = [...document.querySelectorAll("body *")].filter(
            (e) =>
              !e.closest("svg, .canvas-stage, [data-look-skip]") &&
              e.checkVisibility({ visibilityProperty: true }) &&
              !e.closest(".sr-only"),
          );
          for (const e of own) {
            const s = getComputedStyle(e);
            const r = e.getBoundingClientRect();
            if (r.width < 2 || r.height < 2) continue;
            if (s.textTransform === "uppercase" && e.childElementCount === 0) {
              out.add(`uppercase label: ${label(e)}`);
            }
            if (s.borderTopStyle === "dashed" && s.borderTopWidth !== "0px") {
              out.add(`dashed box: ${label(e)}`);
            }
            if (
              e.childElementCount === 0 &&
              e.textContent?.trim() &&
              !/^"?(Rune UI|Geist)/.test(s.fontFamily)
            ) {
              out.add(`not Geist: ${label(e)}`);
            }
            if (
              e.matches("button, a[href], input, select, textarea") &&
              r.top < innerHeight &&
              (r.right > innerWidth + 1 || r.left < -1) &&
              !scrolls(e.parentElement)
            ) {
              out.add(`control cut off: ${label(e)}`);
            }
          }
          if (dark && getComputedStyle(document.body).backgroundColor !== "rgb(0, 0, 0)") {
            out.add("dark ground is not black");
          }
          if (fills && innerWidth >= 1280) {
            const e = document.querySelector(fills);
            const used = e ? e.getBoundingClientRect().width / innerWidth : 0;
            if (used < 0.8) out.add(`${fills} uses ${Math.round(used * 100)}% of the window`);
          }
          return [...out].slice(0, 12);
        },
        { fills, dark: t === "dark" },
      );
      problems.push(...found.map((f) => `${at}: ${f}`));
      // Colours don't change between the large sizes.
      if (width !== 390 && width !== 1440) continue;
      // Not as a script of the page: the production policy rightly refuses that.
      if (!(await page.evaluate(() => "axe" in window))) await page.evaluate(axeSource);
      const axe = await page.evaluate(async () => {
        const { axe } = window as unknown as { axe: typeof import("axe-core") };
        const r = await axe.run(
          // `.ep` is a picture of the person's design, like the canvas.
          { exclude: [["iframe"], [".canvas-stage"], [".ep"], ["[data-look-skip]"]] },
          { resultTypes: ["violations"], iframes: false },
        );
        return r.violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .map(
            (v) =>
              `${v.id}: ${v.nodes
                .slice(0, 3)
                .map((n) => `${n.html.slice(0, 110)} ${n.any[0]?.message ?? ""}`)
                .join(" | ")}`,
          );
      });
      problems.push(...axe.map((f) => `${at}: ${f}`));
    }
  }
  await page.emulateMedia({ colorScheme: null });
  await page.evaluate((v) => {
    if (v) document.documentElement.dataset.theme = v;
    else delete document.documentElement.dataset.theme;
  }, theme);
  await page.setViewportSize(before);
  return problems;
}
