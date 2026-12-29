import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.RUNE_RENDER_PORT ?? 5190);

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results/.playwright",
  reporter: [["list"]],
  workers: 1,
  // GitHub's machines have no graphics chip: there the processor draws.
  timeout: process.env.CI ? 300_000 : 90_000,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${PORT}`,
    // The full Chromium with the real graphics chip; the headless shell draws in software.
    channel: "chromium",
    launchOptions: {
      args: process.env.CI
        ? ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
        : ["--enable-gpu", "--ignore-gpu-blocklist"],
    },
  },
  webServer: {
    command: `pnpm exec vite harness --host 127.0.0.1 --port ${PORT} --strictPort --bypass-lock`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
