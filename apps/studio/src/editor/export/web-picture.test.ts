// @vitest-environment node
import { createDocument, type ImageAsset } from "@rune/document";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createWebPlatform } from "../../platform/web.ts";
import { webPicture } from "./outgoing.ts";

const app = vi.hoisted(() => ({}) as { platform: ReturnType<typeof createWebPlatform> });
vi.mock("../../platform/index.ts", () => ({ getPlatform: () => app.platform }));

const drawn: number[][] = [];
beforeEach(() => {
  drawn.length = 0;
  app.platform = createWebPlatform(`web-picture-${Math.random()}`);
  vi.stubGlobal("createImageBitmap", async () => ({ width: 7000, height: 5000, close() {} }));
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      constructor(width: number, height: number) {
        drawn.push([width, height]);
      }
      getContext = () => ({ drawImage() {} });
      convertToBlob = async ({ type }: { type: string }) => new Blob([new Uint8Array(3)], { type });
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const picture = async (width: number, height: number, mime: "image/jpeg" | "image/gif") => {
  const { sha256, size } = await app.platform.blobs.put(JPEG, mime);
  const storage = { key: `local/${sha256}`, sha256, mime, bytes: size, width, height };
  return { id: "a_1", kind: "image", name: "Photo", origin: "upload", storage } as ImageAsset;
};
const doc = createDocument({ name: "Site" });

it("gives a website a smaller copy of a very large picture", async () => {
  const made = await webPicture(doc, await picture(7000, 5000, "image/jpeg"));
  expect(drawn).toEqual([[4096, 2926]]);
  expect(made).toMatchObject({ mime: "image/jpeg" });
  expect(made?.bytes).toHaveLength(3);
});

it("leaves other pictures, and those that move, as they are", async () => {
  await webPicture(doc, await picture(4096, 3000, "image/jpeg"));
  await webPicture(doc, await picture(7000, 5000, "image/gif"));
  expect(drawn).toEqual([]);
});
