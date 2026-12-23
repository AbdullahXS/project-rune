import { defineConfig, devices } from "@playwright/test";
import { businessServers } from "./e2e/business.playwright.config.ts";

/**
 * business*.spec.ts needs the real backend (`uv sync` in backend/). On a machine without it,
 * RUNE_E2E_NO_BACKEND=1 leaves those specs out.
 */
const backend = !process.env.RUNE_E2E_NO_BACKEND;
if (!backend) delete process.env.RUNE_BUSINESS_E2E;

const PORT = 5180;
/** A production build, for what only exists in one (the service worker). */
const PREVIEW_PORT = 5181;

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
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    acceptDownloads: true,
    viewport: { width: 1600, height: 900 },
  },
  ...(backend && { globalTeardown: "./e2e/business.teardown.ts" }),
  projects: [
    {
      name: "chromium",
      testIgnore: "business*.spec.ts",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1600, height: 900 } },
    },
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
              baseURL: "http://127.0.0.1:5195",
              viewport: { width: 1440, height: 900 },
            },
          },
        ]
      : []),
  ],
  webServer: [
    ...(backend ? businessServers : []),
    {
      command: `pnpm exec vite --host 127.0.0.1 --port ${PORT} --strictPort --bypass-lock`,
      url: `http://127.0.0.1:${PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `pnpm exec vite build --outDir dist/e2e && pnpm exec vite preview --outDir dist/e2e --host 127.0.0.1 --port ${PREVIEW_PORT} --strictPort`,
      url: `http://127.0.0.1:${PREVIEW_PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
