/**
 * Import under the headers of the finished app: the dev server sends none, and pdf.js must do
 * without `eval` and WebAssembly. Needs no other server:
 *   pnpm exec playwright test -c e2e/import.playwright.config.ts
 */
import { defineConfig, devices } from "@playwright/test";

const PORT = 5187;
export default defineConfig({
  testDir: ".",
  testMatch: "import.spec.ts",
  outputDir: "../test-results/import-built",
  reporter: [["list"]],
  workers: 1,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1600, height: 900 },
    serviceWorkers: "block",
  },
  webServer: {
    command: `pnpm exec vite build --outDir dist/import && pnpm exec vite preview --outDir dist/import --host 127.0.0.1 --port ${PORT} --strictPort`,
    cwd: "..",
    env: { RUNE_PREVIEW_POLICY: "1" },
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 240_000,
  },
});
