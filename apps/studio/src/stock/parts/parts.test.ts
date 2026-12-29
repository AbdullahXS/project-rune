import {
  commit,
  createComposition,
  createDocument,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { LAYER_PARTS, SCENE_PARTS } from "@rune/patterns/parts";
import { describe, expect, it } from "vitest";
import { type Part, partPreview, putPart, sceneFor } from "./place.ts";

function film(): { doc: RuneDocument; compId: string; ids: ReturnType<typeof sequentialIds> } {
  const ids = sequentialIds();
  const composition = createComposition({ ids, width: 1920, height: 1080, fps: 25, duration: 20 });
  const made = commit(
    createDocument({ name: "T", ids }),
    [{ type: "composition.add", params: { composition } }],
    { actor: "user", ids },
  );
  if (!made.ok) throw new Error(made.error.message);
  return { doc: made.doc, compId: composition.id, ids };
}
const layerPart = LAYER_PARTS[0] as Part;
const scenePart = SCENE_PARTS.find((p) => p.seconds) as Part;

describe("parts in a film", () => {
  it("begin at the playhead, over the picked layer", () => {
    const { doc, compId, ids } = film();
    const comp = () => made.compositions?.[compId] as NonNullable<typeof doc.compositions>[string];
    let made = doc;
    const add = (time: number, picked: string[] = []) => {
      const placed = putPart(made, comp(), layerPart, { time, picked }, ids);
      const result = commit(made, placed.ops, { actor: "user", ids });
      if (!result.ok) throw new Error(result.error.message);
      made = result.doc;
      return placed.layers;
    };
    const first = add(4);
    expect(comp().layers[first[0] as string]?.start).toBe(4);
    const second = add(6, [first[0] as string]);
    expect(comp().layerOrder.indexOf(second[0] as string)).toBe(1);
  });

  it("make a scene with light and camera, and the next thing joins it", () => {
    const { doc, compId, ids } = film();
    let made = doc;
    const comp = () => made.compositions?.[compId] as NonNullable<typeof doc.compositions>[string];
    const add = (part: Part) => {
      const placed = putPart(made, comp(), part, { time: 3 }, ids);
      const result = commit(made, placed.ops, { actor: "user", ids });
      if (!result.ok) throw new Error(result.error.message);
      made = result.doc;
      return placed;
    };
    add(SCENE_PARTS[0] as Part);
    const own = sceneFor(made, comp(), []);
    const scene = () => made.scenes?.[own?.props.sceneId ?? ""];
    const types = () => Object.values(scene()?.objects ?? {}).map((o) => o.type);
    expect(types()).toContain("camera");
    expect(types()).toContain("light");
    const before = types().length;
    const placed = add(scenePart);
    expect(comp().layerOrder).toHaveLength(1);
    expect(types().length).toBeGreaterThan(before);
    expect(scene()?.objects[placed.objects[0] as string]?.name).toBe(scenePart.name);
  });

  it.each([...LAYER_PARTS, ...SCENE_PARTS].map((p) => [p.id, p] as const))(
    "%s has a preview",
    (_, p) => {
      expect(
        Object.keys(partPreview(createDocument({ name: "T" }).dna, p).compositions ?? {}),
      ).toHaveLength(1);
    },
  );
});
