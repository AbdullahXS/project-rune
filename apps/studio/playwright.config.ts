import { defineConfig, devices } from "@playwright/test";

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
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1600, height: 900 } },
    },
  ],
  webServer: [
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
