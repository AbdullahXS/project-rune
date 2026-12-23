import { lookAt } from "@rune/motion";
import { expect, it } from "vitest";
import type { Objects } from "../src/scene/objects.ts";
import { sightOf } from "../src/scene/reach.ts";

const view = { width: 1920, height: 1080 };
const things = (center: [number, number, number], radius: number) =>
  ({
    balls: (visit: (ball: object, drawn: object) => void) =>
      visit({ center, radius }, { solid: "a" }),
  }) as unknown as Objects;
const camera = (eye: [number, number, number]) => ({
  matrix: lookAt(eye, [0, 0, 0]),
  lens: 50,
  fov: 23,
});

it("the floor in front of things is not cut off, however the camera stands", () => {
  for (const eye of [
    [0, 280, 2650],
    [0, 60, 2650],
    [1500, 900, 1500],
    [0, 2600, 100],
  ] as [number, number, number][]) {
    const objects = things([0, 0, 0], 200);
    const { near } = sightOf(objects, camera(eye), view, -120);
    // Depth at which the lowest edge of the picture meets the floor.
    const tilt = Math.atan2(eye[1], Math.hypot(eye[0], eye[2]));
    const half = Math.atan((18 / 50) * (1080 / 1920));
    const reached = ((eye[1] + 120) / Math.sin(tilt + half)) * Math.cos(half);
    expect(near).toBeLessThanOrEqual(reached);
    expect(near).toBeGreaterThan(reached * 0.5);
  }
});
