import { defineConfig } from "vite";

/** Only the tests use this server. A file saved while they run must not reload their page. */
export default defineConfig({ server: { watch: null, hmr: false } });
