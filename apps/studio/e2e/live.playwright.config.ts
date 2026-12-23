/** One spec against a dev server that is already running (`pnpm dev`): quick, and no second build. */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testIgnore: ["business*.spec.ts", "offline.spec.ts"],
  outputDir: "../../../.tmp/live-results",
  reporter: [["list"]],
  expect: { timeout: 10_000 },
  use: {
    actionTimeout: 10_000,
    ...devices["Desktop Chrome"],
    baseURL: process.env.RUNE_LIVE_URL ?? "http://localhost:5173",
    viewport: { width: 1600, height: 900 },
    acceptDownloads: true,
  },
});
