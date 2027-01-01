// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createWebPlatform } from "../../platform/web.ts";
import { importImage } from "./import.ts";

const app = vi.hoisted(() => ({}) as { platform: ReturnType<typeof createWebPlatform> });
vi.mock("../../platform/index.ts", () => ({ getPlatform: () => app.platform }));
// Drawing needs a browser. What it is asked for is what counts here.
vi.mock("../../platform/web-canvas.ts", () => ({
  WORKERS_DRAW: false,
  pack: async (_: unknown, type: string) => new Blob([new Uint8Array(9)], { type }),
}));

let size = { width: 0, height: 0 };
beforeEach(() => {
  app.platform = createWebPlatform(`import-${Math.random()}`);
  vi.stubGlobal("createImageBitmap", async () => ({ ...size, close() {} }));
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext = () => ({ drawImage() {} });
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const HEAD = [137, 80, 78, 71, 13, 10, 26, 10];
const photo = (width: number, height: number, megabytes: number) => {
  size = { width, height };
  const bytes = new Uint8Array(megabytes * 1024 ** 2);
  bytes.set(HEAD);
  return new File([bytes], "photo.png", { type: "image/png" });
};

it("keeps every pixel of a photograph from a camera, and the file itself", async () => {
  const file = photo(7000, 5000, 20);
  const result = await importImage(file);
  expect(result).toMatchObject({
    ok: true,
    asset: { storage: { width: 7000, height: 5000, mime: "image/png", bytes: file.size } },
  });
  expect(result).not.toHaveProperty("note");
});

it("says so when a picture is larger than a project can take along", async () => {
  const sizes = [
    [9000, 6000, 1],
    [6000, 4000, 26],
  ] as const;
  for (const [width, height, megabytes] of sizes) {
    expect(await importImage(photo(width, height, megabytes))).toMatchObject({
      ok: true,
      asset: { storage: { width: 4096, height: 2731, mime: "image/webp" } },
      note: `photo.png: is very large and was made smaller, from ${width} × ${height} to 4096 × 2731 pixels.`,
    });
  }
  expect(await importImage(photo(4000, 3000, 26))).toMatchObject({
    asset: { storage: { width: 4000, height: 3000 } },
    note: "photo.png: is a very large file and was compressed.",
  });
});
