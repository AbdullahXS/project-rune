import { readFileSync } from "node:fs";
import {
  createDocument,
  createMaterial,
  createScene,
  createSceneObject,
  createTextAnimator,
  type RuneDocument,
  type Scene,
  type SceneObject,
  type VectorAsset,
} from "@rune/document";
import { sceneAt } from "@rune/motion";
import { Box3, Matrix4 } from "three";
import { describe, expect, it } from "vitest";
import { Solids } from "../src/scene/solids/index.ts";
import { parseRanges } from "../src/scene/solids/letters.ts";
import type { SolidPiece } from "../src/scene/solids.ts";
import type { FontFile, RenderAssets } from "../src/types.ts";

const dir = new URL("../node_modules/@fontsource-variable/geist/files/", import.meta.url);
const font = (name: string, set: Partial<FontFile> = {}): FontFile => ({
  id: name,
  bytes: new Uint8Array(readFileSync(new URL(`geist-${name}.woff2`, dir))),
  weight: [100, 900],
  ...set,
});
const latin = font("latin-wght-normal", { unicodeRange: "U+0000-00FF, U+2000-206F" });
const cyrillic = font("cyrillic-wght-normal", { unicodeRange: "U+0400-045F" });
const assets: RenderAssets = {
  image: async () => null,
  font: async () => ({ family: "Geist" }),
  fontFiles: async () => [latin, cyrillic],
};
const material = createMaterial("gold");

function sceneOf(object: SceneObject): Scene {
  const scene = createScene();
  scene.materials[material.id] = material;
  scene.objects[object.id] = object;
  scene.objectOrder.push(object.id);
  return scene;
}
type TextSet = Partial<Parameters<typeof createSceneObject<"text">>[1]>;
const text = (set: TextSet) =>
  createSceneObject("text", {
    size: { v: 100 },
    depth: { v: 20 },
    bevel: { size: { v: 2 }, profile: "round", segments: 3 },
    materials: { front: material.id },
    ...set,
  });

async function make(object: SceneObject, doc: RuneDocument = createDocument({ name: "T" })) {
  const solids = new Solids();
  const scene = sceneOf(object);
  const missing = await solids.prepare(doc, [scene], assets);
  const shape = sceneAt(doc, scene, 0, { width: 100, height: 100 }).solids[0]?.shape;
  if (!shape) throw new Error("nothing to draw");
  return { solids, shape, missing, pieces: solids.pieces(shape) };
}
const boxOf = (pieces: SolidPiece[]) =>
  pieces.reduce((box, p) => {
    p.geometry.computeBoundingBox();
    const own = (p.geometry.boundingBox as Box3).clone();
    return box.union(own.applyMatrix4(new Matrix4().fromArray([...p.matrix])));
  }, new Box3());

describe("solid letters", () => {
  it("stand around the middle, with the depth around z = 0", async () => {
    const { pieces, missing } = await make(text({ text: "HOH" }));
    expect(missing).toEqual([]);
    expect(pieces).toHaveLength(3);
    const { min, max } = boxOf(pieces);
    expect(min.x + max.x).toBeCloseTo(0, 0);
    // The O reaches a little over both lines, so the H decides.
    expect(Math.abs(min.y + max.y)).toBeLessThan(1);
    expect([min.z, max.z]).toEqual([-10, 10]);
    expect(pieces[0]?.geometry).toBe(pieces[2]?.geometry);
  });

  it("are heavier with more weight, and wider with more spacing", async () => {
    const width = async (set: TextSet) => {
      const box = boxOf((await make(text({ text: "Hamburg\nAV", ...set }))).pieces);
      return box.max.x - box.min.x;
    };
    const plain = await width({ weight: 400 });
    expect(await width({ weight: 900 })).toBeGreaterThan(plain * 1.03);
    expect(await width({ weight: 400, tracking: { v: 0.5 } })).toBeCloseTo(plain + 300, 0);
  });

  it("take each character from the file that has it, and name what no file has", async () => {
    const { pieces, missing } = await make(text({ text: "Aж漢" }));
    expect(pieces).toHaveLength(2);
    expect(missing.join()).toMatch(/漢/);
  });

  it("align lines to x = 0", async () => {
    const left = boxOf((await make(text({ text: "HH\nH", align: "left" }))).pieces);
    const right = boxOf((await make(text({ text: "HH\nH", align: "right" }))).pieces);
    expect(left.min.x).toBeGreaterThan(0);
    expect(right.max.x).toBeLessThan(0);
    expect(left.min.x).toBeCloseTo(-right.max.x, 0);
  });

  it("move one by one, each around its own middle", async () => {
    const { id, name, selector } = createTextAnimator({
      selector: { start: { v: 0 }, end: { v: 0.5 } },
    });
    const still = await make(text({ text: "HH" }));
    const turned = await make(
      text({ text: "HH", animators: [{ id, name, selector, rotation: { v: [0, 90, 0] } }] }),
    );
    const centre = (p: SolidPiece | undefined) => {
      const b = boxOf(p ? [p] : []);
      return (b.min.x + b.max.x) / 2;
    };
    expect(turned.pieces[1]?.matrix).toEqual(still.pieces[1]?.matrix);
    // The middle of the letter's advance, a little beside the middle of its ink.
    expect(Math.abs(centre(turned.pieces[0]) - centre(still.pieces[0]))).toBeLessThan(2);
    const b = boxOf([turned.pieces[0] as SolidPiece]);
    expect(b.max.x - b.min.x).toBeCloseTo(20, 1);
  });

  it("never spill beside the letter, however wide the bevel", async () => {
    const all = "ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 &@%$?!#";
    const front = ({ geometry }: SolidPiece) => {
      const index = geometry.getIndex()?.array ?? [];
      const p = geometry.getAttribute("position");
      const group = geometry.groups.find((g) => g.materialIndex === 0);
      let sum = 0;
      for (let i = group?.start ?? 0; i < (group?.start ?? 0) + (group?.count ?? 0); i += 3) {
        const [a = 0, b = 0, c = 0] = [index[i], index[i + 1], index[i + 2]];
        const [ux, uy] = [p.getX(b) - p.getX(a), p.getY(b) - p.getY(a)];
        const [vx, vy] = [p.getX(c) - p.getX(a), p.getY(c) - p.getY(a)];
        sum += Math.abs(ux * vy - uy * vx) / 2;
      }
      return sum;
    };
    for (const weight of [200, 800]) {
      const flat = await make(text({ text: all, weight, bevel: undefined }));
      for (const size of [2, 5, 9]) {
        const bevel = { size: { v: size }, profile: "chamfer", segments: 1 } as const;
        const cut = await make(text({ text: all, weight, bevel }));
        cut.pieces.forEach((piece, i) => {
          const whole = front(flat.pieces[i] as SolidPiece);
          expect(front(piece), `letter ${i} of ${weight}/${size}`).toBeLessThan(whole * 0.97);
        });
      }
    }
  }, 20_000);

  it("draw nothing for empty text or a missing font, and say which", async () => {
    expect((await make(text({ text: " \n" }))).pieces).toEqual([]);
    const solids = new Solids();
    const scene = sceneOf(text({ text: "A" }));
    const none = { ...assets, fontFiles: async () => [] };
    expect(await solids.prepare(createDocument({ name: "T" }), [scene], none)).toHaveLength(1);
  });

  it("read CSS ranges", () => {
    expect(parseRanges("U+26, U+0-7F, u+4??")).toEqual([
      [0x26, 0x26],
      [0, 0x7f],
      [0x400, 0x4ff],
    ]);
  });
});

describe("solid logos", () => {
  const asset = {
    id: "a_logo0001",
    kind: "vector",
    name: "Logo",
    viewBox: [0, 0, 100, 50],
    nodes: {
      v_back0001: {
        id: "v_back0001",
        type: "rect",
        x: 0,
        y: 0,
        width: 100,
        height: 50,
        fill: { token: "color.accent" },
      },
      v_front001: {
        id: "v_front001",
        type: "ellipse",
        cx: 25,
        cy: 25,
        rx: 20,
        ry: 20,
        fill: "#ffffff",
      },
      v_line0001: {
        id: "v_line0001",
        type: "line",
        x1: 60,
        y1: 25,
        x2: 90,
        y2: 25,
        stroke: "#ffffff",
        strokeWidth: 6,
      },
    },
    rootIds: ["v_back0001", "v_front001", "v_line0001"],
    origin: "drawn",
  } as VectorAsset;
  const base = createDocument({ name: "T" });
  const doc: RuneDocument = { ...base, assets: { [asset.id]: asset } };
  const logo = (frontColor: "drawing" | "material") =>
    createSceneObject("vector", {
      assetId: asset.id,
      frontColor,
      materials: { front: material.id },
      depth: { v: 10 },
    });

  it("keep their colours, cut what is covered, and stand around the middle", async () => {
    const { pieces } = await make(logo("drawing"), doc);
    expect(pieces).toHaveLength(2);
    const { min, max } = boxOf(pieces);
    expect([min.x, max.x, min.y, max.y].map(Math.round)).toEqual([-50, 50, -25, 25]);
    const white = pieces.find(
      ({ surfaces: [s] }) => s?.type === "scene" && s.color?.every((c) => c === 1),
    );
    // The circle is left of the middle in the drawing and must stay there.
    expect(boxOf([white as SolidPiece]).min.x).toBeCloseTo(-45, 0);
  });

  it("follow a changed brand colour without a change to the scene", async () => {
    const { solids, shape, pieces } = await make(logo("drawing"), doc);
    const accent = doc.dna.color.accent;
    if (!accent) throw new Error("no accent colour");
    const color = { ...doc.dna.color, accent: { ...accent, value: "#ff0000" } };
    solids.setDocument({ ...doc, dna: { ...doc.dna, color } });
    const colours = (list: SolidPiece[]) =>
      list.map(({ surfaces: [s] }) => (s?.type === "scene" ? s.color : null));
    expect(colours(solids.pieces(shape))).toContainEqual([1, 0, 0, 1]);
    expect(colours(pieces)).not.toContainEqual([1, 0, 0, 1]);
  });

  it("are one body when the material gives the colour", async () => {
    expect((await make(logo("material"), doc)).pieces).toHaveLength(1);
  });
});
