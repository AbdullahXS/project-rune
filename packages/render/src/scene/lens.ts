/** The camera of one render: a thin lens with a point of its aperture, and a sub-pixel shift. */
import { type FrameCamera, type Matrix4, SENSOR_WIDTH } from "@rune/motion";

/**
 * Radius of the aperture in scene units (one unit is one millimetre). The focal length is
 * stretched as a focused lens extends, so the blur matches `blurSize` of motion exactly.
 */
export function apertureRadius(camera: Pick<FrameCamera, "lens" | "blur">): number {
  if (!camera.blur) return 0;
  const { lens } = camera;
  const focus = focusDistance(camera);
  return (lens / (2 * camera.blur.fStop)) * (focus / (focus - lens));
}

export const focusDistance = ({ lens, blur }: Pick<FrameCamera, "lens" | "blur">) =>
  Math.max(blur?.distance ?? 1, lens * 1.01);

/** Share of the lens each render is spread over, so that `count` of them leave no gaps. */
export const lensShare = (count: number) => 1.15 / Math.sqrt(count);

/**
 * How far one render has to be spread: pixels for each unit of 1 / distance, and at most.
 * Null when nothing would be seen of it.
 */
export function lensFill(
  camera: FrameCamera,
  size: { width: number; height: number },
  range: { near: number; far: number },
  count: number,
): { scale: number; focus: number; reach: number } | null {
  const radius = apertureRadius(camera);
  if (!radius || count < 2) return null;
  const focus = 1 / focusDistance(camera);
  const scale = radius * lensShare(count) * ((size.width * camera.lens) / SENSOR_WIDTH);
  const most = Math.max(Math.abs(1 / range.near - focus), Math.abs(1 / range.far - focus)) * scale;
  const reach = Math.min(most, size.height * 0.03);
  return reach < 0.6 ? null : { scale, focus, reach };
}

/** 1 / distance of a floor at height `y`, across the picture: at 0,0, and its change over x and y. */
export function floorNearness(view: LensView, y: number): [number, number, number] {
  const { world: m, projection: q } = view;
  const drop = y - (m[13] as number);
  if (Math.abs(drop) < 1e-6) return [0, 0, 0];
  // A ray at -1..1 in the picture, one unit deep, falls by this much.
  const fall = (x: number, up: number) =>
    ((x + (q[8] as number)) / (q[0] as number)) * (m[1] as number) +
    ((up + (q[9] as number)) / (q[5] as number)) * (m[5] as number) -
    (m[9] as number);
  const at = fall(-1, -1) / drop;
  return [at, fall(1, -1) / drop - at, fall(-1, 1) / drop - at];
}

export interface LensView {
  /** Camera space to scene space. */
  world: Matrix4;
  projection: Matrix4;
}

/**
 * `point` is on the unit disk, `shift` in pixels. The frustum is sheared against the lens point,
 * so the plane in focus stays where it is.
 */
export function lensView(
  camera: FrameCamera,
  size: { width: number; height: number },
  range: { near: number; far: number },
  point: [number, number],
  shift: [number, number],
): LensView {
  const tanX = SENSOR_WIDTH / 2 / camera.lens;
  const tanY = (tanX * size.height) / size.width;
  const radius = apertureRadius(camera);
  const a = point[0] * radius;
  const b = point[1] * radius;
  const focus = focusDistance(camera);
  const m = camera.matrix;
  const world = [...m];
  for (let i = 0; i < 3; i++) {
    world[12 + i] = (m[12 + i] as number) + (m[i] as number) * a + (m[4 + i] as number) * b;
  }
  const { near, far } = range;
  const projection = [
    ...[1 / tanX, 0, 0, 0],
    ...[0, 1 / tanY, 0, 0],
    -a / (focus * tanX) - (2 * shift[0]) / size.width,
    -b / (focus * tanY) - (2 * shift[1]) / size.height,
    -(far + near) / (far - near),
    -1,
    ...[0, 0, (-2 * far * near) / (far - near), 0],
  ];
  return { world, projection };
}

/**
 * The same view in a floor mirror at height `y`. It is a real camera below the floor whose picture
 * is the reflection upside down, so no face turns inside out.
 */
export function mirrorView(view: LensView, y: number): LensView {
  const world = view.world.map((v, i) => {
    const row = i % 4;
    const column = Math.floor(i / 4);
    if (row === 3) return v;
    // Mirrored, then its up axis turned back so that the axes stay right-handed.
    const flip = column === 1 ? -1 : 1;
    if (row !== 1) return v * flip;
    return column === 3 ? 2 * y - v : -v * flip;
  });
  const projection = [...view.projection];
  projection[9] = -(projection[9] as number);
  return { world, projection };
}
