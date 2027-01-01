import { readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { extensionFrame } from "./extension-frame-plugin.ts";
import { licences } from "./licences-plugin.ts";
import { serviceWorker } from "./sw-plugin.ts";

const { version } = JSON.parse(
  readFileSync(new URL("../desktop/src-tauri/tauri.conf.json", import.meta.url), "utf8"),
);

const licenceList = licences();

export default defineConfig({
  define: { __RUNE_VERSION__: JSON.stringify(version) },
  plugins: [react(), tailwindcss(), extensionFrame(), licenceList.page, serviceWorker()],
  server: {
    port: 5173,
    // Same-origin API in dev, so HttpOnly cookies just work. The backend serves /auth/*, /projects/*
    // with no prefix; its cookie paths ("/" and "/auth") are moved under /api so the browser sends them.
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        rewrite: (path) => path.replace(/^\/api/, ""),
        cookiePathRewrite: { "/auth": "/api/auth", "/": "/api" },
      },
    },
  },
  // Development only: what workers need is prepared at the start. Found later, it makes the page load
  // again in the middle of the work.
  optimizeDeps: {
    entries: ["index.html", "src/**/*.worker.ts", "../../packages/*/src/**/*.worker.ts"],
  },
  worker: { plugins: () => [licenceList.worker] },
  test: {
    // Whole panels are drawn in some tests, which takes a while on a busy computer.
    testTimeout: 15_000,
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
