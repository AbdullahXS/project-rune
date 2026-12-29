import { defineConfig, devices } from "@playwright/test";
import { businessServers } from "./e2e/business.playwright.config.ts";
import { APP_PORT } from "./e2e/business-ports.ts";

/**
 * business*.spec.ts needs the real backend (`uv sync` in backend/). On a machine without it,
 * RUNE_E2E_NO_BACKEND=1 leaves those specs out.
 */
const engine = process.env.RUNE_E2E_ENGINE;
const backend = !process.env.RUNE_E2E_NO_BACKEND && !engine;
if (!backend) delete process.env.RUNE_BUSINESS_E2E;

/**
 * RUNE_E2E_ENGINE=chromium runs the specs named in HOSTED in Chromium, on the production build under
 * exactly the production policy, as on a hosted Studio.
 *
 * RUNE_E2E_ENGINE=webkit (every browser on an iPhone, Safari, the Mac app) or =firefox runs only
 * this selection, in that engine: the production build with the production policy, which also
 * loads far quicker than hundreds of separate files. What an engine cannot do is skipped in the
 * spec, with the reason.
 */
const ENGINES = ["webkit", "firefox", "chromium"] as const;
const ENGINE_SPECS = [
  "about",
  "artboard",
  "canvas-tools",
  "components",
  "composition",
  "composition-3d",
  "composition-media",
  "create",
  "engines",
  "export",
  "film",
  "film-words",
  "frames",
  "history",
  "images",
  "inspector",
  "interaction",
  "layers",
  "mesh",
  "motion",
  "new-project",
  "offline",
  "paint",
  "photo",
  "picture",
  "print",
  "prototype",
  "recovery",
  "resilience",
  "rune-file",
  "safety",
  "second-window",
  "settings",
  "text",
  "undo-redo",
  "vector",
  "vector-shapes",
  "vector-tools",
].map((name) => `**/${name}.spec.ts`);
const HOSTED = [
  "backup",
  "export",
  "film-tools",
  "hosted",
  "hosted-wasm",
  "local-ai",
  "offline",
  "recovery",
  "second-window",
].map((name) => `**/${name}.spec.ts`);
if (engine && !ENGINES.some((e) => e === engine)) {
  throw new Error(`RUNE_E2E_ENGINE is ${ENGINES.join(" or ")}, not "${engine}".`);
}

const PORT = 5180;
/** A production build, for what only exists in one (the service worker). */
const PREVIEW_PORT = 5181;
/**
 * Fingers instead of a mouse. These two run touch*.spec.ts and nothing else, on the built app: its
 * styles come in the order people get them, and the first test does not wait up to 20 s for the dev
 * server to translate hundreds of files.
 */
const FINGERS = [
  { name: "phone", viewport: { width: 390, height: 844 } },
  { name: "tablet", viewport: { width: 820, height: 1180 } },
].map(({ name, viewport }) => ({
  name,
  testMatch: "touch*.spec.ts",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${PREVIEW_PORT}`,
    viewport,
    hasTouch: true,
    isMobile: true,
  },
}));
if (engine) process.env.RUNE_PREVIEW_POLICY = "1";

// ADR-0015: the suite must pass with no AI configuration at all. Strip any AI credentials from the
// environment before the dev server and workers are spawned.
for (const key of Object.keys(process.env)) {
  if (/^(ANTHROPIC|OPENAI|GOOGLE_GENERATIVE_AI|GEMINI|MISTRAL|COHERE|OLLAMA)_/i.test(key)) {
    delete process.env[key];
  }
}

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: `http://127.0.0.1:${engine ? PREVIEW_PORT : PORT}`,
    trace: "retain-on-failure",
    acceptDownloads: true,
    viewport: { width: 1600, height: 900 },
  },
  ...(backend && { globalTeardown: "./e2e/business.teardown.ts" }),
  projects: engine
    ? [
        {
          name: engine,
          testMatch: engine === "chromium" ? HOSTED : ENGINE_SPECS,
          // The other two open the editor more slowly than Chromium.
          timeout: 120_000,
          expect: { timeout: 15_000 },
          use: {
            browserName: engine as (typeof ENGINES)[number],
            // Without a window Firefox on Linux does not ask for the graphics driver and then
            // refuses WebGL 2, which films and 3D are drawn with. CI gives it a screen in memory.
            headless: !(
              engine === "firefox" &&
              process.platform === "linux" &&
              process.env.DISPLAY
            ),
            // And there the processor draws: allowed only when asked for.
            ...(engine === "firefox" && {
              launchOptions: {
                firefoxUserPrefs: {
                  "webgl.force-enabled": true,
                  // Firefox saves WebP and AVIF and then shows them in a new tab, and Playwright
                  // does not count that as a download. Here they are only saved.
                  "browser.download.force_save_internally_handled_attachments": true,
                },
              },
            }),
            // Only offline.spec.ts is about it; elsewhere it would hide requests from the tests.
            serviceWorkers: "block",
            screenshot: "only-on-failure",
            trace: "on-first-retry",
          },
        },
        ...(engine === "chromium" ? FINGERS : []),
      ]
    : [
        {
          name: "chromium",
          testIgnore: ["business*.spec.ts", "hosted*.spec.ts", "touch*.spec.ts"],
          use: { ...devices["Desktop Chrome"], viewport: { width: 1600, height: 900 } },
        },
        ...FINGERS,
        ...(backend
          ? [
              {
                name: "business",
                testMatch: "business*.spec.ts",
                // One database behind them, and each spec builds on its own accounts.
                workers: 1,
                timeout: 240_000,
                expect: { timeout: 15_000 },
                use: {
                  ...devices["Desktop Chrome"],
                  baseURL: `http://127.0.0.1:${APP_PORT}`,
                  viewport: { width: 1440, height: 900 },
                },
              },
            ]
          : []),
      ],
  webServer: [
    ...(backend ? businessServers : []),
    ...(engine
      ? []
      : [
          {
            command: `pnpm exec vite --host 127.0.0.1 --port ${PORT} --strictPort --bypass-lock`,
            url: `http://127.0.0.1:${PORT}`,
            reuseExistingServer: false,
            timeout: 60_000,
          },
        ]),
    {
      command: `pnpm exec vite build --outDir dist/e2e && pnpm exec vite preview --outDir dist/e2e --host 127.0.0.1 --port ${PREVIEW_PORT} --strictPort`,
      url: `http://127.0.0.1:${PREVIEW_PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
