import type { FrameSolid, SceneFrame } from "@rune/motion";
import { placeMatrix } from "@rune/motion";
import { BoxGeometry } from "three";
import { describe, expect, it } from "vitest";
import { boxCorners, meetSolid, pickSolid, solidBox } from "../src/scene/pick.ts";
import type { SolidMaker } from "../src/scene/solids.ts";

const cube = new BoxGeometry(100, 100, 100);
const maker = {
  pieces: () => [
    {
      geometry: cube,
      surfaces: [{ type: "scene", material: "r" }],
      matrix: placeMatrix([0, 50, 0], [0, 0, 0], [1, 1, 1]),
      opacity: 1,
    },
  ],
} as unknown as SolidMaker;
const solid = (id: string, ...at: [number, number, number][]) =>
  ({
    id,
    shape: {},
    matrices: at.map((p) => placeMatrix(p, [0, 0, 0], [1, 1, 1])),
  }) as unknown as FrameSolid;
const scene = (...solids: FrameSolid[]) => ({ solids }) as unknown as SceneFrame;

describe("picking in a scene", () => {
  const ray = { from: [0, 50, 1000], direction: [0, 0, -2] } as never;
  it("takes the nearest object, any of its copies, from outside or behind", () => {
    const s = scene(solid("far", [0, 0, -500]), solid("near", [900, 0, 0], [0, 0, 100]));
    expect(pickSolid(maker, s, ray)).toBe("near");
    expect(pickSolid(maker, scene(solid("a", [200, 0, 0])), ray)).toBeNull();
    expect(pickSolid(maker, scene(), ray)).toBeNull();
    expect(pickSolid(maker, scene(solid("behind", [0, 0, 2000])), ray)).toBeNull();
  });
  it("says where the ray meets it", () => {
    const met = meetSolid(maker, scene(solid("a", [0, 0, 100])), ray);
    expect(met?.id).toBe("a");
    met?.point.forEach((v, i) => {
      expect(v).toBeCloseTo([0, 50, 150][i] as number, 4);
    });
  });
  it("measures an object in its own space", () => {
    const box = solidBox(maker, solid("a", [900, 0, 0]));
    expect(box).toEqual({ min: [-50, 0, -50], max: [50, 100, 50] });
    expect(box && boxCorners(box, placeMatrix([10, 0, 0], [0, 0, 0], [1, 2, 1]))[7]).toEqual([
      60, 200, 50,
    ]);
  });
});
