import { test as base, expect, type Page } from "@playwright/test";

/** Origins the app may talk to: the Vite dev server (set from baseURL) and the Google Fonts hosts. */
const ALLOWED_HOSTS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]);

export interface Traffic {
  /** Every http(s) URL requested by any frame of the page. */
  urls: string[];
  dialogs: string[];
  /** URLs that are neither the dev server nor an allowed font host. */
  foreign(baseURL: string): string[];
}

/**
 * Auto fixture on every test: records all requests (ADR-0015, local-first: nothing may leave
 * the dev server except Google Fonts) and fails the test if any JS dialog (alert/confirm/prompt)
 * ever opens.
 */
export const test = base.extend<{ traffic: Traffic }>({
  traffic: [
    async ({ page, baseURL }, use) => {
      const urls: string[] = [];
      const dialogs: string[] = [];
      page.on("request", (r) => {
        if (/^https?:/.test(r.url())) urls.push(r.url());
      });
      page.on("dialog", (d) => {
        dialogs.push(`${d.type()}: ${d.message()}`);
        void d.dismiss();
      });
      const traffic: Traffic = {
        urls,
        dialogs,
        foreign: (base) =>
          urls.filter((u) => {
            const url = new URL(u);
            return url.origin !== new URL(base).origin && !ALLOWED_HOSTS.has(url.hostname);
          }),
      };
      await use(traffic);
      expect(dialogs, "no JS dialog may open").toEqual([]);
      expect(
        traffic.foreign(baseURL ?? "http://127.0.0.1:5180"),
        "no foreign network requests",
      ).toEqual([]);
    },
    { auto: true },
  ],
});

/** What a test may need that not every engine has. Asked of the engine, never of its name. */
const FEATURES = {
  "drawing in a worker": "there is no OffscreenCanvas",
  "video writing": "there is no VideoEncoder",
  "video reading": "there is no VideoDecoder",
  "sound playing": "there is no AudioContext",
} as const;

/** A test that imports Rune's source files needs the dev server; the engine runs use the build. */
export const BUILT = !!process.env.RUNE_E2E_ENGINE;
export const NEEDS_SOURCES = "imports source files, which the production build does not have";

/**
 * For the runs with RUNE_E2E_ENGINE: ends the test as left out where the engine lacks what comes
 * next. Call it just before that, so that everything up to there is still tested. In the usual run
 * nothing is ever left out.
 */
export async function needs(page: Page, ...features: (keyof typeof FEATURES)[]): Promise<void> {
  if (!BUILT) return;
  // Not on the app's own page: there Rune has already put something in place of what is missing.
  const blank = await page.context().newPage();
  await blank.goto("/icon.svg");
  const has: Record<keyof typeof FEATURES, boolean> = await blank.evaluate(() => ({
    "drawing in a worker": typeof OffscreenCanvas !== "undefined",
    "video writing": typeof VideoEncoder !== "undefined",
    "video reading": typeof VideoDecoder !== "undefined",
    "sound playing": typeof AudioContext !== "undefined",
  }));
  await blank.close();
  for (const feature of features) {
    base.skip(!has[feature], `Not in this engine: ${feature} (${FEATURES[feature]})`);
  }
}

export { expect, type Page };
