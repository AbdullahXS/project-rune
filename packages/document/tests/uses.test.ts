import { describe, expect, it } from "vitest";
import {
  type AssetUse,
  assetUses,
  cameraPathId,
  createComposition,
  createLayer,
  packCameraPath,
  type RuneDocument,
  sequentialIds,
} from "../src/index.ts";
import { failCode, fixture, insert, mustCommit } from "./helpers.ts";

const picture = (id: string, extra: object = {}) => ({
  id,
  kind: "image",
  name: id,
  origin: "upload",
  storage: {
    key: `local/${id}`,
    mime: "image/png",
    bytes: 10,
    width: 4,
    height: 4,
    sha256: "a".repeat(64),
  },
  ...extra,
});
const [OLD, NEW, EDITED] = ["a_old00000001", "a_new00000001", "a_edit0000001"];

/** The old picture shown twice, behind a section on two screen sizes, when shared, and adjusted. */
function project(): RuneDocument {
  const { doc, rootId } = fixture();
  const pageId = doc.pageOrder[0] as string;
  const show = (id: string) => ({ id, type: "image", name: "Picture", props: { assetId: OLD } });
  const behind = { backgroundLayers: [{ type: "image", assetId: OLD }] };
  return mustCommit(doc, [
    { type: "asset.add", params: { asset: picture(OLD) } },
    { type: "asset.add", params: { asset: picture(NEW) } },
    {
      type: "asset.add",
      params: { asset: picture(EDITED, { edit: { source: OLD, adjust: { exposure: 1 } } }) },
    },
    insert(rootId, {
      id: "n_sec0000001",
      type: "section",
      name: "Section",
      props: {},
      style: { base: behind, mobile: behind },
    }),
    insert("n_sec0000001", show("n_img0000001")),
    insert("n_sec0000001", show("n_img0000002")),
    { type: "page.update", params: { pageId, seo: { ogImage: OLD } } },
  ]);
}
const keys = (uses: AssetUse[]) => uses.map((u) => u.key).sort();
const swap = (extra: object = {}) => [
  { type: "asset.swap", params: { assetId: OLD, withId: NEW, ...extra } },
];

describe("where a file is used", () => {
  it("lists each place once", () => {
    const doc = project();
    expect(keys(assetUses(doc, OLD))).toEqual([
      "node:n_img0000001:content",
      "node:n_img0000002:content",
      "node:n_sec0000001:background",
      `share:${doc.pageOrder[0]}`,
      `source:${EDITED}`,
    ]);
    expect(assetUses(doc, NEW)).toEqual([]);
  });

  it("swaps every place, and leaves adjusted pictures their original", () => {
    const doc = project();
    const next = mustCommit(doc, swap());
    expect(keys(assetUses(next, OLD))).toEqual([`source:${EDITED}`]);
    expect(assetUses(next, NEW)).toHaveLength(4);
    // Both screen sizes changed, not only the first found.
    expect(JSON.stringify(next.nodes)).not.toContain(OLD);
    expect(next.assets).toEqual(doc.assets);
  });

  it("leaves the shake that was measured on one film behind when another takes its place", () => {
    const footage = (id: string) => ({
      ...picture(id),
      kind: "video",
      storage: {
        ...{ ...picture(id).storage, mime: "video/mp4", width: 640, height: 360 },
        ...{ duration: 4, fps: 30, hasAudio: false },
      },
    });
    const { doc } = fixture();
    const composition = createComposition({ name: "Film" });
    const moved = [0, 9, -9, 0];
    const camera = packCameraPath({
      ...{ from: 0, step: 0.04 },
      ...{ x: moved, y: moved, angle: moved, scale: moved },
    });
    const path = cameraPathId(camera);
    const clip = createLayer(composition, "video", {
      props: {
        assetId: OLD,
        stabilise: { strength: 1, smoothness: 1, zoom: 1.2, path },
      } as never,
    });
    const next = mustCommit(doc, [
      {
        type: "asset.add",
        params: { asset: { ...footage(OLD), cameraPaths: { [path]: camera } } },
      },
      { type: "asset.add", params: { asset: footage(NEW) } },
      { type: "composition.add", params: { composition } },
      { type: "layer.add", params: { compositionId: composition.id, layers: [clip] } },
      ...swap(),
    ]);
    const swapped = next.compositions?.[composition.id]?.layers[clip.id];
    expect(swapped?.props).toMatchObject({ assetId: NEW });
    expect(swapped?.props).not.toHaveProperty("stabilise");
    expect(next.assets[OLD]).not.toHaveProperty("cameraPaths");
    expect(next.assets[NEW]).not.toHaveProperty("cameraPaths");
  });

  it("swaps only the places asked for", () => {
    const next = mustCommit(project(), swap({ uses: ["node:n_img0000002:content"] }));
    expect(keys(assetUses(next, NEW))).toEqual(["node:n_img0000002:content"]);
    expect(assetUses(next, OLD)).toHaveLength(4);
  });

  it("knows the pictures particles are made of", () => {
    const doc = project();
    const ids = sequentialIds("dust");
    const comp = createComposition({ name: "Dust", ids });
    const dust = createLayer(comp, "particles", { ids });
    dust.props.look = { kind: "asset", assetIds: [NEW, OLD] };
    comp.layers[dust.id] = dust;
    comp.layerOrder = [dust.id];
    const use = `layer:${comp.id}:${dust.id}`;
    const withDust: RuneDocument = { ...doc, compositions: { [comp.id]: comp } };
    expect(keys(assetUses(withDust, OLD))).toContain(use);
    const next = mustCommit(withDust, swap({ uses: [use] }));
    expect(keys(assetUses(next, OLD))).not.toContain(use);
    const after = next.compositions?.[comp.id]?.layers[dust.id];
    expect(after?.type === "particles" && after.props.look).toEqual({
      kind: "asset",
      assetIds: [NEW, NEW],
    });
  });

  it("refuses what cannot be swapped", () => {
    const doc = project();
    expect(failCode(doc, swap({ withId: "a_none0000001" }))).toBe("NOT_FOUND");
    expect(failCode(doc, swap({ uses: ["node:n_none:content"] }))).toBe("NOT_FOUND");
    const drawn = mustCommit(doc, [
      {
        type: "asset.add",
        params: {
          asset: {
            id: "a_vec00000001",
            kind: "vector",
            name: "Shape",
            origin: "drawn",
            viewBox: [0, 0, 10, 10],
            rootIds: [],
            nodes: {},
          },
        },
      },
    ]);
    expect(failCode(drawn, swap({ withId: "a_vec00000001" }))).toBe("INVALID_TARGET");
  });
});

it("counts the mask of an adjusted picture, which stays when files are exchanged", () => {
  const CUT = "a_cut00000001";
  const doc = mustCommit(project(), [
    {
      type: "asset.add",
      params: {
        asset: picture(CUT, { edit: { source: NEW, adjust: { mask: { asset: OLD } } } }),
      },
    },
  ]);
  expect(keys(assetUses(doc, OLD))).toContain(`source:${CUT}`);
  const cut = mustCommit(doc, swap()).assets[CUT];
  expect(cut?.kind === "image" && cut.edit?.adjust.mask).toEqual({ asset: OLD });
});
