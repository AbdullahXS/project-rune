import { expect, it } from "vitest";
import { applyOverride, assetUses, NodeSchema, type RuneNode } from "../src/index.ts";
import { expectValid, failCode, fixture, insert, mustCommit } from "./helpers.ts";

const [STILL, TOUR] = ["a_still0000001", "a_tour00000001"];
const IMAGE = "n_image000001";
const file = (id: string, more: object) => ({
  key: `local/${id}`,
  sha256: "a".repeat(64),
  bytes: 10,
  width: 640,
  height: 360,
  ...more,
});
const still = {
  ...{ id: STILL, kind: "image", name: "Still", origin: "upload" },
  storage: file(STILL, { mime: "image/png" }),
};
const tour = {
  ...{ id: TOUR, kind: "video", name: "Tour", origin: "upload" },
  storage: file(TOUR, { mime: "video/mp4", duration: 4, fps: 25, hasAudio: true }),
};

function project() {
  const { doc, rootId } = fixture();
  const film = { assetId: TOUR, autoplay: true, loop: true };
  return mustCommit(doc, [
    { type: "asset.add", params: { asset: still } },
    { type: "asset.add", params: { asset: tour } },
    insert(rootId, {
      id: "n_sec0000001",
      type: "section",
      children: [{ id: IMAGE, type: "image", props: { assetId: STILL, film } }],
    }),
  ] as never);
}

it("is a picture that can play, and the film counts as used", () => {
  const doc = project();
  expectValid(doc);
  expect(assetUses(doc, TOUR)).toMatchObject([{ at: "node", nodeId: IMAGE, as: "film" }]);
  expect(assetUses(doc, STILL)).toHaveLength(1);
});

it("takes nothing but footage for a film", () => {
  const props = { film: { assetId: STILL } };
  const op = { type: "node.updateProps", params: { nodeId: IMAGE, props } };
  expect(failCode(project(), [op] as never)).toBeTruthy();
  expect(NodeSchema.safeParse({ ...project().nodes[IMAGE], props: { film: {} } }).success).toBe(
    false,
  );
});

it("shows the other picture where an instance has one, and not the film", () => {
  const node = project().nodes[IMAGE] as RuneNode;
  expect(applyOverride(node, { assetId: "a_other0000001" }).props).toEqual({
    assetId: "a_other0000001",
  });
  expect(applyOverride(node, { hidden: true }).props).toHaveProperty("film");
});
