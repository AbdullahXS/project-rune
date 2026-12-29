/**
 * The organisation area against the real backend:
 *   pnpm exec playwright test -c e2e/business.playwright.config.ts
 * Needs `uv` and the backend's environment (`uv sync` in backend/).
 */
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";
import { APP_PORT, BACKEND_PORT } from "./business-ports.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const studio = fileURLToPath(new URL("..", import.meta.url));
const backend = fileURLToPath(new URL("../../../backend", import.meta.url));
const python = `uv run --no-sync --project "${backend}" python "${here}business-backend.py"`;

// The specs skip themselves under the default config, which has no backend.
process.env.RUNE_BUSINESS_E2E = "1";

/** The backend and the app pointed at it, also used by the main config. */
export const businessServers = [
  {
    command: `${python} ${BACKEND_PORT}`,
    url: `http://127.0.0.1:${BACKEND_PORT}/capabilities`,
    cwd: studio,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: "pipe" as const,
  },
  {
    command: `pnpm exec vite --config e2e/business.vite.config.ts --host 127.0.0.1 --port ${APP_PORT} --strictPort --bypass-lock`,
    url: `http://127.0.0.1:${APP_PORT}`,
    cwd: studio,
    reuseExistingServer: false,
    timeout: 60_000,
  },
];

export default defineConfig({
  testDir: ".",
  testMatch: "business*.spec.ts",
  // Outside apps/studio/test-results, which the main suite empties.
  outputDir: "../../../.tmp/business-results",
  reporter: [["list"]],
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 15_000 },
  globalTeardown: "./business.teardown.ts",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${APP_PORT}`,
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    trace: "retain-on-failure",
  },
  webServer: businessServers,
});
