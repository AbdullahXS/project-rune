/** A PDF or a picture of a page shows the still of a film. The film itself is never read for it. */
import { commit, createDocument, createId } from "@rune/document";
import { expect, it, vi } from "vitest";
import { loadResources } from "./layout.ts";

const read = vi.hoisted(() => [] as string[]);
vi.mock("../../platform/index.ts", () => ({
  getPlatform: () => ({
    blobs: {
      get: async (sha256: string) => {
        read.push(sha256);
        return undefined;
      },
    },
  }),
}));
vi.mock("../editorial/measurer.ts", () => ({
  installMeasurer: () => undefined,
  settleMeasures: async () => undefined,
}));
vi.mock("./font-cache.ts", () => ({ loadWebFonts: async () => null }));

const [STILL, TOUR] = ["a".repeat(64), "b".repeat(64)];
const storage = (sha256: string, mime: string) => ({
  ...{ key: `local/${sha256}`, sha256, mime, bytes: 9, width: 640, height: 360 },
});

it("reads the picture and not the film", async () => {
  const start = createDocument({ name: "Site" });
  const pageId = start.pageOrder[0]!;
  const still = {
    ...{ id: "a_still0000001", kind: "image", name: "Still", origin: "upload" },
    storage: storage(STILL, "image/jpeg"),
  };
  const tour = {
    ...{ id: "a_tour00000001", kind: "video", name: "Tour", origin: "upload" },
    storage: { ...storage(TOUR, "video/mp4"), duration: 4, fps: 25, hasAudio: false },
  };
  const image = { type: "image", props: { assetId: still.id, film: { assetId: tour.id } } };
  const made = commit(
    start,
    [
      { type: "asset.add", params: { asset: still } },
      { type: "asset.add", params: { asset: tour } },
      {
        type: "node.insert",
        params: {
          parentId: start.pages[pageId]!.rootId,
          node: { type: "section", children: [image] },
        },
      },
    ] as never,
    { actor: "user", ids: createId },
  );
  if (!made.ok) throw new Error(JSON.stringify(made.error));
  const { warnings } = await loadResources(made.doc, [pageId]);
  expect(read).toEqual([STILL]);
  expect(warnings.filter((w) => w.includes("Tour"))).toEqual([]);
});
