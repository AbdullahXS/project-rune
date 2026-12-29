/** Takes an object out of its groups without moving it: what they did to it becomes its own. */
import type { Scene, SceneObject, Vec3 } from "@rune/document";
import { apply4, IDENTITY4, type Matrix4, multiply4, placeMatrix } from "@rune/motion";
import { anglesOf, column, dot } from "./view.ts";

type Values = Partial<Pick<SceneObject, "position" | "rotation" | "scale">>;

/** The groups around an object, the nearest first, as far as `end`. */
function groupsOf(scene: Scene, o: SceneObject, end?: string): SceneObject[] {
  const found: SceneObject[] = [];
  for (let id = o.parentId; id && id !== end; id = scene.objects[id]?.parentId) {
    const group = scene.objects[id];
    if (!group || found.includes(group)) break;
    found.push(group);
  }
  return found;
}

/** The innermost group that all of them are in. */
export function sharedGroup(scene: Scene, objects: readonly SceneObject[]): string | undefined {
  const [first, ...rest] = objects.map((o) => groupsOf(scene, o).map((g) => g.id));
  return first?.find((id) => rest.every((ids) => ids.includes(id)));
}

const still = (value: object) => Object.keys(value).every((k) => k === "v");
const neat = (v: Vec3) => v.map((n) => Math.round(n * 1e6) / 1e6 + 0) as Vec3;

/** The directions and stretch of a matrix, or null when it is askew. */
function apart(m: Matrix4): { rotation: Vec3; scale: Vec3 } | null {
  const axes = [column(m, 0), column(m, 1), column(m, 2)] as [Vec3, Vec3, Vec3];
  const scale = axes.map((a) => Math.hypot(...a)) as Vec3;
  if (scale.some((s) => s < 1e-9)) return null;
  const [x, y, z] = axes.map((a, i) => a.map((n) => n / (scale[i] as number))) as [
    Vec3,
    Vec3,
    Vec3,
  ];
  if ([dot(x, y), dot(y, z), dot(z, x)].some((d) => Math.abs(d) > 1e-6)) return null;
  const mirrored =
    x[0] * (y[1] * z[2] - y[2] * z[1]) +
      x[1] * (y[2] * z[0] - y[0] * z[2]) +
      x[2] * (y[0] * z[1] - y[1] * z[0]) <
    0;
  if (!mirrored) return { rotation: anglesOf(x, y, z), scale };
  const back = (v: Vec3) => v.map((n) => -n) as Vec3;
  return { rotation: anglesOf(back(x), back(y), back(z)), scale: back(scale) };
}

/**
 * The values `o` needs to stay where it is in the group `into`, or why it cannot stay. Only what
 * holds at every moment counts, keys included.
 */
export function carry(
  scene: Scene,
  o: SceneObject,
  into: string | undefined,
): Values | { problem: string } {
  const groups = groupsOf(scene, o, into);
  if (!groups.length) return {};
  const about = (group: SceneObject, what: string) => ({
    problem: `“${group.name}” ${what}. Take “${o.name}” out of it first.`,
  });
  let around: Matrix4 = IDENTITY4;
  for (const g of groups) {
    if (g.hidden) return about(g, "is hidden");
    if (g.type === "group" && g.copies) return about(g, "makes copies");
    if (![g.position, g.rotation, g.scale].every(still)) return about(g, "moves by itself");
    around = multiply4(placeMatrix(g.position.v, g.rotation.v, g.scale.v), around);
  }
  const zero = apply4(around, [0, 0, 0]);
  const place = (v: Vec3) => neat(apply4(around, v));
  /** A direction, as the handles of a curved path are. */
  const lead = (v: Vec3) => neat(apply4(around, v).map((n, i) => n - (zero[i] as number)) as Vec3);
  const position = {
    ...o.position,
    v: place(o.position.v),
    ...(o.position.keys && {
      keys: o.position.keys.map((k) => ({
        ...k,
        v: place(k.v),
        ...(k.pathIn && { pathIn: lead(k.pathIn) }),
        ...(k.pathOut && { pathOut: lead(k.pathOut) }),
      })),
    }),
  } as SceneObject["position"];

  const outer = apart(around);
  const even =
    outer && Math.max(...outer.scale) - Math.min(...outer.scale) < 1e-6 * Math.abs(outer.scale[0]);
  const turned = !outer || outer.rotation.some((r) => Math.abs(r) > 1e-6);
  // A camera that looks at something is turned by that alone.
  const aims = o.type === "camera" && Boolean(o.targetId);
  if (still(o.rotation) && still(o.scale)) {
    const own = apart(multiply4(around, placeMatrix([0, 0, 0], o.rotation.v, o.scale.v)));
    if (!own) return about(groups[0] as SceneObject, "is stretched");
    return {
      position,
      ...(!aims && { rotation: { v: neat(own.rotation) } }),
      scale: { v: neat(own.scale) },
    };
  }
  if (!even || (turned && !aims && !still(o.rotation))) {
    return about(groups[0] as SceneObject, `turns or stretches it while “${o.name}” is animated`);
  }
  const by = outer.scale[0];
  const grow = (v: Vec3) => neat(v.map((n) => n * by) as Vec3);
  const rotation =
    turned && !aims
      ? apart(multiply4(around, placeMatrix([0, 0, 0], o.rotation.v, [1, 1, 1])))?.rotation
      : undefined;
  return {
    position,
    ...(rotation && { rotation: { v: neat(rotation) } }),
    scale: {
      ...o.scale,
      v: grow(o.scale.v),
      ...(o.scale.keys && { keys: o.scale.keys.map((k) => ({ ...k, v: grow(k.v) })) }),
    } as SceneObject["scale"],
  };
}
