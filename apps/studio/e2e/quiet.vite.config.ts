import { defineConfig, mergeConfig } from "vite";
import base from "../vite.config.ts";

/** The dev server without reloading: a page under test keeps its code, a new page gets the latest. */
export default mergeConfig(
  base,
  defineConfig({
    cacheDir: "../../.tmp/quiet-vite",
    optimizeDeps: { entries: ["index.html", "src/**/*.{ts,tsx}", "!src/**/*.test.{ts,tsx}"] },
    server: { hmr: false },
  }),
);
