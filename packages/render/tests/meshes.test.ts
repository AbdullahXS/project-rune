import {
  commit,
  createDocument,
  createMaterial,
  createModifier,
  createScene,
  createSceneObject,
  MESH_MIME,
  type Modifier,
  type Operation,
  type SceneObject,
} from "@rune/document";
import { loadSolids, meshIssues, shape, volume, writeMesh } from "@rune/mesh";
import { sceneAt } from "@rune/motion";
import { beforeAll, describe, expect, it } from "vitest";
import { Solids } from "../src/scene/solids/index.ts";

const base = createScene();
const red = createMaterial("plastic", { name: "Red" });
const blue = createMaterial("plastic", { name: "Blue" });
beforeAll(() => loadSolids());

async function solidsOf(objects: SceneObject[], more: Operation[] = [], file?: Blob) {
  const r = commit(
    createDocument({ name: "T" }),
    [
      { type: "scene.add", params: { scene: base } },
      ...more,
      { type: "object.add", params: { sceneId: base.id, materials: [red, blue], objects } },
    ],
    { actor: "user" },
  );
  if (!r.ok) throw new Error(r.error.message);
  const scene = r.doc.scenes?.[base.id];
  if (!scene) throw new Error("no scene");
  const solids = new Solids();
  const missing = await solids.prepare(r.doc, [scene], {
    image: async () => null,
    font: async () => ({ family: "serif" }),
    file: async () => file ?? null,
  });
  return {
    solids,
    missing,
    shapeOf: (id: string, t = 0) => {
      const found = sceneAt(r.doc, scene, t, { width: 100, height: 100 }).solids.find(
        (s) => s.id === id,
      );
      if (!found) throw new Error("not in the frame");
      return found.shape;
    },
  };
}
const box = (modifiers: Modifier[] = [], set = {}) =>
  createSceneObject("shape", {
    material: red.id,
    shape: "box",
    size: { v: [100, 100, 100] },
    radius: { v: 0 },
    ...(modifiers.length && { modifiers }),
    ...set,
  });

describe("bodies after their modifiers", () => {
  it("leave an object without modifiers to the way it was always drawn", async () => {
    const plain = box();
    const off = box([createModifier("subdivide", { off: true })]);
    const { solids, shapeOf } = await solidsOf([plain, off]);
    expect(shapeOf(plain.id).type).toBe("shape");
    expect(shapeOf(off.id)).toEqual(shapeOf(plain.id));
    expect(solids.pieces(shapeOf(off.id))[0]?.geometry).toBe(
      solids.pieces(shapeOf(plain.id))[0]?.geometry,
    );
  });

  it("are cut by another body, wherever that stands, and take its material along", async () => {
    const cutter = box([], { material: blue.id, position: { v: [50, 0, 0] } });
    const made = box([createModifier("boolean", { how: "subtract", objectId: cutter.id })], {
      // Turned and moved: the cut happens in the box's own space.
      position: { v: [0, 0, 0] },
      scale: { v: [1, 1, 1] },
    });
    const { solids, shapeOf } = await solidsOf([made, cutter]);
    const body = solids.body(shapeOf(made.id));
    if (!body) throw new Error("no body");
    expect(meshIssues(body.mesh)).toEqual([]);
    expect(volume(body.mesh)).toBeCloseTo(500_000, -1);
    expect(body.surfaces).toEqual([
      { type: "scene", material: red.id },
      { type: "scene", material: blue.id },
    ]);
    // One wall of the cut is the cutter's.
    expect([...body.mesh.material].filter((m) => m === 1)).toHaveLength(1);
    expect(solids.problems(shapeOf(made.id)).size).toBe(0);
  });

  it("follow animated values, and say what a modifier could not do", async () => {
    const twist = createModifier("twist", {
      angle: { v: 0, keys: [{ t: 0, v: 0 } as never, { t: 1, v: 90 } as never] },
    });
    const lost = createModifier("boolean");
    const o = box([createModifier("subdivide", { levels: 2, smooth: false }), twist, lost]);
    const { solids, shapeOf } = await solidsOf([o]);
    const top = (t: number) =>
      Array.from(solids.body(shapeOf(o.id, t))?.mesh.points ?? []).map((v) => Math.round(v));
    expect(top(0)).not.toEqual(top(1));
    expect(top(1)).toEqual(top(5));
    expect([...solids.problems(shapeOf(o.id)).keys()]).toEqual([2]);
  });
});

describe("stored meshes", () => {
  const mesh = shape("box", [10, 20, 30]);
  const bytes = writeMesh(mesh);
  const asset = {
    id: "a_mesh000001",
    kind: "mesh",
    name: "Body",
    origin: "upload",
    storage: { key: "local/x", sha256: "a".repeat(64), bytes: bytes.length, mime: MESH_MIME },
    stats: { points: 8, faces: 6 },
  } as const;
  const add: Operation = { type: "asset.add", params: { asset } };
  const o = createSceneObject("mesh", { assetId: asset.id, materials: [red.id] });

  it("are drawn from their file", async () => {
    const { solids, shapeOf, missing } = await solidsOf([o], [add], new Blob([bytes]));
    expect(missing).toEqual([]);
    const [piece] = solids.pieces(shapeOf(o.id));
    expect(piece?.geometry.getIndex()?.count).toBe(36);
    expect(piece?.bothSides).toBe(false);
  });

  it("are named as missing when the file is gone or damaged", async () => {
    for (const file of [undefined, new Blob([bytes.slice(0, 60)]), new Blob(["no mesh"])]) {
      const { solids, shapeOf, missing } = await solidsOf([o], [add], file);
      expect(missing).toEqual(["Body"]);
      expect(solids.pieces(shapeOf(o.id))).toEqual([]);
    }
  });
});
