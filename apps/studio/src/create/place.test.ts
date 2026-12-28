import { describe, expect, it } from "vitest";
import { buildProject } from "../features/projects/project-builder.ts";
import { createEditorStore } from "../store/editor-store.ts";
import { openInWorkspace } from "../workspaces/opening.ts";
import { asBackground, gradientAsset, gradientBackground, place } from "./place.ts";

const GRADIENT = {
  type: "linear" as const,
  angle: 90,
  stops: [
    { color: "#112233", at: 0 },
    { color: "#AABBCC", at: 1 },
  ],
};
async function film() {
  const doc = await buildProject({
    workspace: "video",
    kind: "graphic",
    templateId: "blank",
    name: "Film",
    size: { width: 1920, height: 1080 },
  });
  const store = createEditorStore({ doc, save: async () => {} });
  openInWorkspace(store);
  return store;
}

describe("taking material into an open film", () => {
  it("adds a layer that fits the frame, as one step, and leaves the pages alone", async () => {
    const store = await film();
    const { compositionId, doc } = store.getState();
    const nodes = doc.nodes;
    expect(place(store, gradientAsset("Dusk", GRADIENT as never))).toBe(true);
    const comp = store.getState().doc.compositions![compositionId!]!;
    const layer = comp.layers[comp.layerOrder.at(-1)!]!;
    expect(layer.type).toBe("vector");
    expect(layer.name).toBe("Dusk");
    expect(store.getState().doc.nodes).toEqual(nodes);
    store.getState().undo();
    expect(store.getState().doc.compositions![compositionId!]!.layerOrder).toEqual(
      doc.compositions![compositionId!]!.layerOrder,
    );
    store.dispose();
  });
  it("a background fills the frame, behind everything", async () => {
    const store = await film();
    const { compositionId, doc } = store.getState();
    place(store, gradientAsset("Front", GRADIENT as never));
    expect(await asBackground(store, gradientAsset("Back", GRADIENT as never))).toBe(true);
    expect(gradientBackground(store, GRADIENT as never)).toBe(true);
    const comp = store.getState().doc.compositions![compositionId!]!;
    const names = comp.layerOrder.map((id) => comp.layers[id]!.name);
    expect(names.indexOf("Back")).toBeLessThan(names.indexOf("Front"));
    const back = comp.layers[comp.layerOrder[names.indexOf("Back")]!]!;
    // 400 by 300 has to cover 1920 by 1080.
    expect(back.transform.scale.v[0]).toBeCloseTo(4.8);
    expect(store.getState().doc.nodes).toEqual(doc.nodes);
    store.dispose();
  });
  it("draws an icon large enough and in a colour that shows on the frame", async () => {
    const store = await film();
    const id = store.getState().compositionId!;
    const black = { ...gradientAsset("Mark", GRADIENT as never), viewBox: [0, 0, 24, 24] as never };
    for (const node of Object.values(black.nodes)) {
      node.fill = { token: "color.text" } as never;
      delete (node as { fillGradient?: unknown }).fillGradient;
    }
    place(store, black);
    const { doc } = store.getState();
    const comp = doc.compositions![id]!;
    const layer = comp.layers[comp.layerOrder.at(-1)!]!;
    expect(layer.transform.scale.v[1] * 24).toBeGreaterThan(comp.height / 4);
    const asset = doc.assets[(layer.props as { assetId: string }).assetId]!;
    const fills = Object.values((asset as typeof black).nodes).map((n) => n.fill);
    expect(comp.background).toBe("#000000");
    expect(fills).toEqual(["#ffffff"]);
    store.dispose();
  });
});
