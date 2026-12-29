/**
 * Extensions in a real browser under the production headers. Needs no other server:
 *   pnpm exec playwright test -c e2e/extension-sandbox.playwright.config.ts
 */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "extension-sandbox.spec.ts",
  outputDir: "../../../.tmp/extension-results",
  reporter: [["list"]],
  workers: 1,
  use: {
    ...devices["Desktop Chrome"],
    launchOptions: {
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    },
  },
});
