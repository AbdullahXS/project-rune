import { defineConfig, mergeConfig } from "vite";
import base from "../vite.config.ts";
import { BACKEND_PORT } from "./business-ports.ts";

// As the files in infrastructure build it: with everything that needs a server (ADR-0060).
process.env.VITE_RUNE_SERVER = "1";

/** The app's own dev server, with /api pointed at the end-to-end backend. */
export default mergeConfig(
  base,
  defineConfig({
    // Its own dependency cache, filled up front: with reloading off, a late discovery would
    // break the lazy chunk that needed it.
    cacheDir: "../../.tmp/business-vite",
    optimizeDeps: { entries: ["index.html", "src/**/*.{ts,tsx}", "!src/**/*.test.{ts,tsx}"] },
    server: {
      proxy: { "/api": { target: `http://127.0.0.1:${BACKEND_PORT}` } },
      // A source edit during the run must not reload the page under a test.
      hmr: false,
      watch: null,
    },
  }),
);
