import {
  commit,
  createComposition,
  createDocument,
  createScene,
  defaultDNA,
  sequentialIds,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { getEntry } from "../src/catalog.ts";
import {
  LAYER_PARTS,
  partsFor,
  placeLayers,
  placeObjects,
  SCENE_PARTS,
} from "../src/film/parts.ts";
import { buildDNA, resolveTheme } from "../src/theme.ts";

const plain = defaultDNA();
const LOOKS = [
  [
    "a project that lacks our names",
    {
      ...plain,
      color: { ink: { value: "#101010", role: "text" }, paper: { value: "#fafafa", role: "bg" } },
      font: { only: Object.values(plain.font)[0] },
    } as typeof plain,
  ],
  ["a project from a template", buildDNA(resolveTheme(getEntry("film-supper")?.look as never))],
] as const;
const SIZES = [
  { width: 1920, height: 1080, fps: 25, duration: 40 },
  { width: 1080, height: 1920, fps: 30, duration: 3 },
];

describe("parts of films", () => {
  it("are at least ten for video, for motion and for 3D", () => {
    for (const kind of ["video", "motion", "three-d"] as const)
      expect(partsFor(kind).length, kind).toBeGreaterThanOrEqual(10);
    const all = [...LAYER_PARTS, ...SCENE_PARTS];
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    expect(new Set(all.map((p) => p.name)).size).toBe(all.length);
  });

  describe.each(LOOKS)("in %s", (_look, dna) => {
    it.each(LAYER_PARTS.map((p) => [p.id, p] as const))("%s goes into a film", (_, part) => {
      for (const size of SIZES) {
        const ids = sequentialIds();
        const base = createDocument({ name: "T", ids, dna });
        const at = 11.5;
        const { ops, layers } = placeLayers(part, base.dna, size, at, ids);
        const start = Math.max(0, Math.min(at, size.duration - part.seconds));
        expect(Math.min(...layers.map((l) => l.start))).toBeCloseTo(start, 1);
        for (const l of layers) expect(l.end).toBeLessThanOrEqual(size.duration + 0.001);
        const film = createComposition({ ids, ...size });
        const composition = {
          ...film,
          layers: Object.fromEntries(layers.map((l) => [l.id, l])),
          layerOrder: layers.map((l) => l.id),
        };
        const made = commit(base, [...ops, { type: "composition.add", params: { composition } }], {
          actor: "user",
          ids,
        });
        expect(made.ok ? "" : made.error.message).toBe("");
      }
    });

    it.each(SCENE_PARTS.map((p) => [p.id, p] as const))("%s goes into a scene", (_, part) => {
      const ids = sequentialIds();
      const base = createDocument({ name: "T", ids, dna });
      const room = { width: 1920, height: 1080, duration: 8 };
      const { objects, materials, root } = placeObjects(
        part,
        base.dna,
        room,
        { width: 700, at: [0, -200, 0], start: 2.5 },
        ids,
      );
      // One thing that can be taken as a whole, and the light stays as it is.
      expect(objects.filter((o) => !o.parentId).map((o) => o.id)).toEqual([root]);
      expect(objects.some((o) => o.type === "camera" || o.type === "light")).toBe(false);
      const scene = {
        ...createScene({ name: "S" }, ids),
        objects: Object.fromEntries(objects.map((o) => [o.id, o])),
        objectOrder: objects.map((o) => o.id),
        materials: Object.fromEntries(materials.map((m) => [m.id, m])),
      };
      const made = commit(base, [{ type: "scene.add", params: { scene } }] as never, {
        actor: "user",
        ids,
      });
      expect(made.ok ? "" : made.error.message).toBe("");
    });
  });
});
