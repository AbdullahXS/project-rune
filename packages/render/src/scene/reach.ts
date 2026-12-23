/** What the camera sees of a moment: for fitting shadow maps and its own depth range. */
import { type FrameCamera, SENSOR_WIDTH } from "@rune/motion";
import type { Reach } from "./lights.ts";
import type { Objects } from "./objects.ts";
import { type Ball, Bounds, column, dot, sub, type V3 } from "./volume.ts";

export interface Sight {
  reach: Reach | null;
  near: number;
  far: number;
  /** Middle depth of each solid from the camera, for drawing glass back to front. */
  depths: Map<string, number>;
}

export function sightOf(
  objects: Objects,
  camera: FrameCamera,
  view: { width: number; height: number },
  floor: number | undefined,
): Sight {
  const eye = column(camera.matrix, 3);
  const [right, up, back] = [0, 1, 2].map((i) => column(camera.matrix, i)) as [V3, V3, V3];
  const tanX = SENSOR_WIDTH / 2 / camera.lens;
  const tanY = (tanX * view.height) / view.width;
  const inside = ({ center, radius }: Ball) => {
    const d = sub(center, eye);
    const depth = -dot(d, back);
    if (depth < -radius) return false;
    const spare = radius * 1.5 + Math.abs(depth) * 0.08;
    return (
      Math.abs(dot(d, right)) <= depth * tanX + spare &&
      Math.abs(dot(d, up)) <= depth * tanY + spare
    );
  };
  // A floor or backdrop far larger than the things on it would spread the maps too thin. It is
  // still drawn into them; they are only not fitted to it.
  const radii: number[] = [];
  objects.balls(({ radius }) => radii.push(radius));
  const usual = Float64Array.from(radii).sort()[(radii.length - 1) >> 1] ?? 0;
  const all = new Bounds();
  const seen = new Bounds();
  const main = new Bounds();
  const sums = new Map<string, [number, number]>();
  let closest = Infinity;
  let farthest = 0;
  objects.balls((ball, drawn) => {
    all.include(ball);
    if (ball.radius <= usual * 4) {
      main.include(ball);
      if (inside(ball)) seen.include(ball);
    }
    const depth = -dot(sub(ball.center, eye), back);
    closest = Math.min(closest, depth - ball.radius);
    farthest = Math.max(farthest, depth + ball.radius);
    const sum = sums.get(drawn.solid) ?? [0, 0];
    sums.set(drawn.solid, [sum[0] + depth, sum[1] + 1]);
  });
  const whole = all.ball;
  const core = main.ball ?? whole;
  const shown = seen.ball ?? core;
  let reach: Reach | null = null;
  if (whole && core && shown) {
    // A scene that fits is taken whole, so its shadows do not shift as the camera turns.
    const fitted = core.radius <= shown.radius * 2.5 ? core : shown;
    // Room for the soft edges that reach past what casts them.
    reach = { all: whole, seen: { center: fitted.center, radius: fitted.radius * 1.25 } };
  }
  let far = Math.max(farthest * 1.1, 10);
  // A floor runs to the horizon.
  if (floor !== undefined) far = Math.max(far, Math.abs(eye[1] - floor) * 60, far * 8);
  // It also comes nearer than the things on it: up to the lowest edge of the picture.
  if (floor !== undefined) {
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      const fall = x * tanX * right[1] + y * tanY * up[1] - back[1];
      const depth = (floor - eye[1]) / fall;
      if (depth > 0) closest = Math.min(closest, depth);
    }
  }
  const near = Math.max(Math.min(closest * 0.8, far / 4), far / 20000, 0.5);
  return {
    reach,
    near,
    far,
    depths: new Map([...sums].map(([id, [sum, n]]) => [id, sum / n])),
  };
}
