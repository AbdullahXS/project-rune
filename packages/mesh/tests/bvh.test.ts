import * as fc from "fast-check";
import { expect, it } from "vitest";
import { buildBvh, castRay, faceAt, shape } from "../src/index.ts";

it("meets the same triangle as trying them all, piles included", () => {
  // On a grid: triangles of 1e-300 units have no inside a ray could tell.
  const number = fc.integer({ min: -4000, max: 4000 }).map((v) => v / 1000);
  const some = fc.constantFrom(-1, 0, 0.5, 1);
  fc.assert(
    fc.property(
      fc.array(fc.oneof(number, some), { minLength: 9, maxLength: 900 }),
      fc.tuple(number, number, number),
      fc.tuple(number, number, number),
      (list, from, way) => {
        const corners = Float32Array.from(list.slice(0, list.length - (list.length % 9)));
        if (Math.hypot(...way) < 1e-3) return;
        const all = buildBvh(corners);
        const hit = castRay(all, from, way);
        let near = Infinity;
        for (let t = 0; t < corners.length; t += 9) {
          const one = castRay(buildBvh(corners.slice(t, t + 9)), from, way);
          if (one) near = Math.min(near, one.distance);
        }
        expect(hit?.distance ?? Infinity).toBe(near);
      },
    ),
    { numRuns: 300, seed: 2 },
  );
}, 60_000);

it("looks at a small part of a large mesh", () => {
  const ball = shape("sphere", [2, 2, 2], 256);
  const hit = faceAt(ball, [0.1, 0.2, 5], [0, 0, -1])!;
  expect(hit.distance).toBeCloseTo(5 - Math.sqrt(1 - 0.05), 3);
  expect(ball.loop(hit.face).every((p) => ball.point(p)[2] > 0.9)).toBe(true);
});
