import { defineConfig } from "vitest/config";

export default defineConfig({
  // These tests calculate a lot, and GitHub's computers do so at very different speeds.
  test: { include: ["tests/**/*.test.ts"], testTimeout: 20_000 },
});
