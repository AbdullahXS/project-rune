import type { Scene, Vec3 } from "@rune/document";
import { apply4, type SceneFrame } from "@rune/motion";
import type { Renderer } from "@rune/render";

/** How large things in a scene are and where they stand, as they show at this moment. Pure. */

export interface Box3 {
  min: Vec3;
  max: Vec3;
}
type Probe = Pick<Renderer, "boxOf">;

/** An object and everything inside it. */
export function family(scene: Scene, ids: readonly string[]): string[] {
  const chosen = new Set(ids);
  // Groups may stand after what is in them, so until nothing is added any more.
  for (let size = -1; size !== chosen.size; ) {
    size = chosen.size;
    for (const o of Object.values(scene.objects)) {
      if (o.parentId && chosen.has(o.parentId)) chosen.add(o.id);
    }
  }
  return [...chosen];
}

export function join(boxes: readonly Box3[]): Box3 | null {
  if (!boxes.length) return null;
  const edge = (pick: (...n: number[]) => number, of: "min" | "max") =>
    [0, 1, 2].map((i) => pick(...boxes.map((b) => b[of][i] as number))) as Vec3;
  return { min: edge(Math.min, "min"), max: edge(Math.max, "max") };
}

/** The box of one object in the scene, along its axes, with all its copies. */
export function boxOf(probe: Probe, frame: SceneFrame, id: string): Box3 | null {
  const own = probe.boxOf(frame, id);
  const solid = frame.solids.find((s) => s.id === id);
  if (!own || !solid) return null;
  const { min, max } = own;
  return join(
    solid.matrices.map((m) => {
      const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
        apply4(m, [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]]),
      );
      return join(corners.map((c) => ({ min: c, max: c }))) as Box3;
    }),
  );
}

/** Around these objects and what is in them, or around everything solid. */
export function boundsOf(
  probe: Probe,
  frame: SceneFrame,
  scene: Scene,
  ids: readonly string[] | null,
): Box3 | null {
  const wanted = ids && new Set(family(scene, ids));
  return join(
    frame.solids.flatMap((s) =>
      !wanted || wanted.has(s.id) ? (boxOf(probe, frame, s.id) ?? []) : [],
    ),
  );
}

export const middleOf = ({ min, max }: Box3): Vec3 =>
  min.map((v, i) => (v + (max[i] as number)) / 2) as Vec3;
export const ballOf = (box: Box3) => ({
  center: middleOf(box),
  radius: Math.max(1, Math.hypot(...box.max.map((v, i) => v - (box.min[i] as number))) / 2),
});

const meets = (a: Box3, b: Box3) =>
  [0, 1, 2].every(
    (i) =>
      (a.min[i] as number) < (b.max[i] as number) - 1e-6 &&
      (b.min[i] as number) < (a.max[i] as number) - 1e-6,
  );

/**
 * Where something of this size stands free: at `at`, else to the sides of it, else in rows nearer to the viewer.
 * `right` and `near` lie in the floor as seen from the view; `seen` says what the view shows.
 */
export function freePlace(
  taken: readonly Box3[],
  size: Box3,
  at: Vec3,
  { right, near }: { right: Vec3; near: Vec3 },
  seen: (p: Vec3) => boolean,
): Vec3 {
  const wide = Math.max(...[0, 1, 2].map((i) => (size.max[i] as number) - (size.min[i] as number)));
  const step = Math.max(1, wide * 0.6);
  let spare: Vec3 | null = null;
  for (let row = 0; row < 8; row++) {
    for (let k = 0; k < 25; k++) {
      const side = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step;
      const p = at.map(
        (v, i) => v + (right[i] as number) * side + (near[i] as number) * row * step * 1.5,
      ) as Vec3;
      const moved = {
        min: size.min.map((v, i) => v + (p[i] as number)) as Vec3,
        max: size.max.map((v, i) => v + (p[i] as number)) as Vec3,
      };
      if (taken.some((b) => meets(b, moved))) continue;
      if (seen(p)) return p;
      spare ??= p;
    }
  }
  return spare ?? at;
}
