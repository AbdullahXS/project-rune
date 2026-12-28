import {
  dieline,
  dielineOf,
  KINDS,
  type Kind,
  kindOf,
  type LayerId,
  placeOf,
} from "@rune/dielines";
import {
  createDocument,
  type Operation,
  type RuneDocument,
  SceneSchema,
  sequentialIds,
  validateDocument,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import { newPageOps, pageSize, placedBox, updateOps } from "./model.ts";
import { buildScene, type FaceArt, START, spaceOf } from "./scene.ts";

const none: ReadonlySet<LayerId> = new Set();
const box = (id: string, values = {}) => dieline(kindOf(id) as Kind, values);
const start = (name: string) =>
  createEditorStore({ doc: createDocument({ name }), save: async () => {} });
const named = (doc: RuneDocument, name: string) =>
  Object.values(doc.nodes).filter((n) => n.name === name);
const valid = (doc: RuneDocument) => validateDocument(JSON.parse(JSON.stringify(doc))).ok;

function withBox(id: string) {
  const store = start("Pack");
  const d = box(id);
  const plan = newPageOps(store.getState().doc, d, none);
  if (!plan) throw new Error("no page");
  const r = store.getState().dispatch(plan.ops, { label: "Add" });
  if (!r.ok) throw new Error(r.error.message);
  const asset = Object.values(store.getState().doc.assets).find((a) => a.kind === "vector");
  if (asset?.kind !== "vector") throw new Error("no asset");
  return { store, d, asset, pageId: plan.pageId };
}

describe("a flat box on its page", () => {
  it("has a page of its size, a frame for each face, and locked lines on top; one undo", () => {
    const { store, d, asset, pageId } = withBox("tuck");
    const { doc } = store.getState();
    expect(valid(doc)).toBe(true);
    expect(doc.pages[pageId]?.artboard).toEqual(pageSize(d));
    const placed = placedBox(doc, asset.id, null);
    expect(placed?.pageId).toBe(pageId);
    expect(placed?.lines.locked).toBe(true);
    expect(placed?.box.children.at(-1)).toBe(placed?.lines.id);
    for (const p of d.net.panels.filter((p) => p.use === "face")) {
      expect(named(doc, p.name)).toHaveLength(1);
    }
    store.getState().undo();
    expect(store.getState().doc.assets).toEqual({});
    expect(store.getState().doc.pageOrder).not.toContain(pageId);
  });

  it("new sizes move the frames and keep their artwork; another kind adds what is missing", () => {
    const { store, d, asset, pageId } = withBox("tuck");
    const front = named(store.getState().doc, "Front")[0];
    if (!front) throw new Error("no front");
    const add: Operation = {
      type: "node.insert",
      params: { parentId: front.id, node: { type: "text", props: { text: "Tea" } } },
    };
    expect(store.getState().dispatch([add], { label: "Text" }).ok).toBe(true);
    const length = (d.values.length as number) + 80;
    const wide = box("tuck", { ...d.values, length });
    const ops = updateOps(store.getState().doc, asset, d, wide, none);
    expect(store.getState().dispatch(ops, { label: "Update" }).ok).toBe(true);
    let { doc } = store.getState();
    const after = doc.nodes[front.id];
    const grown = Number(after?.style.base.width) - Number(front.style.base.width);
    expect(grown).toBeCloseTo((80 * 96) / 25.4, 1);
    expect(after?.children).toHaveLength(1);
    expect(doc.pages[pageId]?.artboard).toEqual(pageSize(wide));

    const now = doc.assets[asset.id];
    if (now?.kind !== "vector") throw new Error("gone");
    const tray = box("tray");
    const more = updateOps(doc, now, wide, tray, none);
    expect(store.getState().dispatch(more, { label: "Update" }).ok).toBe(true);
    ({ doc } = store.getState());
    expect(doc.nodes[front.id]?.children).toHaveLength(1);
    for (const p of tray.net.panels.filter((p) => p.use === "face")) {
      expect(named(doc, p.name).length).toBeGreaterThan(0);
    }
    const stored = doc.assets[asset.id];
    expect(stored?.kind === "vector" && dielineOf(stored.recipe)?.kind.id).toBe("tray");
    expect(valid(doc)).toBe(true);
  });
});

describe("the folded box", () => {
  it.each(KINDS.map((k) => [k.id]))("%s is a scene the project accepts", (id) => {
    for (const film of [undefined, 4]) {
      const store = start("3D");
      const view = { width: 1280, height: 720, ...(film && { film }) };
      const built = buildScene(
        box(id),
        new Map<string, FaceArt>(),
        START,
        view,
        sequentialIds("s"),
      );
      expect(SceneSchema.safeParse(built.scene).error?.issues).toBeUndefined();
      const r = store
        .getState()
        .dispatch(
          [
            ...built.assets.map((asset): Operation => ({ type: "asset.add", params: { asset } })),
            { type: "scene.add", params: { scene: built.scene } },
            { type: "composition.add", params: { composition: built.composition } },
          ],
          { label: "3D" },
        );
      expect(r.ok ? "" : r.error.message).toBe("");
    }
  });

  it("closes to the size of the box and opens to the flat shape", () => {
    const d = box("mailer", { length: 200, width: 100, height: 50, board: 1, bleed: 0 });
    const size = (share: number) => {
      const { min, max } = spaceOf(d, share);
      return max.map((v, i) => v - (min[i] as number)) as [number, number, number];
    };
    const [l, w, h] = size(1);
    for (const [got, inner] of [
      [l, 200],
      [w, 100],
      [h, 50],
    ] as const) {
      expect(got).toBeGreaterThanOrEqual(inner);
      expect(got).toBeLessThan(inner + 12);
    }
    expect(size(0)[0]).toBeCloseTo(d.frame.width, 1);
    expect(placeOf(d, d.net.panels[0]?.id as string, [0, 0], 0)[2]).toBeCloseTo(0);
  });
});
