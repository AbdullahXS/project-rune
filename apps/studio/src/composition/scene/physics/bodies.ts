import {
  isSolid,
  type RuneDocument,
  type Scene,
  type SceneObject,
  type Vec3,
} from "@rune/document";
import type { Mesh } from "@rune/mesh";
import { type Matrix4, objectMatrix, type SceneFrame, sceneAt, vec3At } from "@rune/motion";
import {
  type BodyForm,
  back,
  fromDegrees,
  type Key,
  type PhysicsBody,
  type PhysicsWorld,
  type Quat,
  times,
  turned,
} from "@rune/physics/keys";
import type { Renderer } from "@rune/render";

/** The bodies of a scene as the simulation needs them, and what it gives back as keyframes. */

/** Units per second per second: a unit is about a centimetre. */
const GRAVITY = 981;
export const PHYSICS = { weight: 1, bounce: 0.2, friction: 0.6 } as const;

export interface Falling {
  id: string;
  name: string;
  /** Rotation of the object itself where it begins. */
  turn: Vec3;
  reach: number;
  position: Key[];
  rotation: Key[];
}
export interface Setup {
  world: PhysicsWorld;
  falling: Falling[];
  /** In words, what keeps bodies from falling as they should. */
  notes: string[];
}

const parentsOf = (scene: Scene, o: SceneObject): SceneObject[] => {
  const out: SceneObject[] = [];
  for (let at = o.parentId; at && out.length < 64; ) {
    const parent: SceneObject | undefined = scene.objects[at];
    if (!parent) break;
    out.push(parent);
    at = parent.parentId;
  }
  return out;
};
const even = (s: Vec3) =>
  s[0] > 0 && Math.max(...s) - Math.min(...s) < 1e-6 * Math.max(...s.map(Math.abs));
/** Whether all groups around an object keep its angles, so that turns can be told apart. */
const angular = (scene: Scene, o: SceneObject, t: number) =>
  parentsOf(scene, o).every((p) => even(vec3At(p.scale, t)));

/** Turn of the groups around an object, from the outside in. */
const turnAround = (scene: Scene, o: SceneObject, t: number) =>
  parentsOf(scene, o).reduceRight<Quat>(
    (q, p) => times(q, fromDegrees(vec3At(p.rotation, t))),
    [0, 0, 0, 1],
  );

const place = (m: Matrix4): Vec3 => [m[12] as number, m[13] as number, m[14] as number];
const through = (m: Matrix4, x: number, y: number, z: number): Vec3 =>
  [0, 1, 2].map(
    (i) =>
      (m[i] as number) * x +
      (m[4 + i] as number) * y +
      (m[8 + i] as number) * z +
      (m[12 + i] as number),
  ) as Vec3;

/** Points of the mesh by the part they belong to: letters and pieces are bodies of their own. */
function shells(mesh: Mesh): number[][] {
  const root = Int32Array.from({ length: mesh.pointCount }, (_, i) => i);
  const find = (i: number) => {
    let at = i;
    while (root[at] !== at) {
      root[at] = root[root[at] as number] as number;
      at = root[at] as number;
    }
    return at;
  };
  for (let f = 0; f < mesh.faceCount; f++) {
    const [first = 0, ...rest] = mesh.loop(f);
    for (const p of rest) root[find(p)] = find(first);
  }
  const groups = new Map<number, number[]>();
  for (let p = 0; p < mesh.pointCount; p++) {
    const r = find(p);
    const list = groups.get(r);
    if (list) list.push(p);
    else groups.set(r, [p]);
  }
  return [...groups.values()].filter((g) => g.length > 2);
}

function formOf(
  o: SceneObject,
  mesh: Mesh,
  matrices: readonly Matrix4[],
  at: { position: Vec3; turn: Quat },
  moves: boolean,
): BodyForm {
  const undo = back(at.turn);
  // Each copy where it is, seen from the body.
  const points = matrices.map((m) => {
    const out = new Float32Array(mesh.pointCount * 3);
    for (let p = 0; p < mesh.pointCount; p++) {
      const w = through(m, ...(mesh.point(p) as Vec3));
      out.set(turned(undo, w.map((v, i) => v - (at.position[i] as number)) as Vec3), p * 3);
    }
    return out;
  });
  if (
    o.type === "shape" &&
    o.shape === "sphere" &&
    points.length === 1 &&
    !o.modifiers?.some((m) => !m.off)
  ) {
    const size = [0, 1, 2].map((k) => {
      let most = 0;
      for (let i = k; i < (points[0]?.length ?? 0); i += 3) {
        most = Math.max(most, Math.abs(points[0]?.[i] as number));
      }
      return most;
    }) as Vec3;
    const most = Math.max(...size);
    if (most - Math.min(...size) < most * 0.01) return { kind: "ball", radius: most };
  }
  if (moves) {
    const groups = shells(mesh);
    const parts = points.flatMap((all) =>
      groups.map((g) => Float32Array.from(g.flatMap((p) => [...all.subarray(p * 3, p * 3 + 3)]))),
    );
    return { kind: "hulls", parts };
  }
  const index: number[] = [];
  points.forEach((_, copy) => {
    const base = copy * mesh.pointCount;
    for (let f = 0; f < mesh.faceCount; f++) {
      const loop = mesh.loop(f);
      for (let i = 2; i < loop.length; i++) {
        index.push(
          base + (loop[0] as number),
          base + (loop[i - 1] as number),
          base + (loop[i] as number),
        );
      }
    }
  });
  const all = new Float32Array(points.length * mesh.pointCount * 3);
  points.forEach((p, copy) => {
    all.set(p, copy * mesh.pointCount * 3);
  });
  return { kind: "surface", points: all, index: Uint32Array.from(index) };
}

export function setUp(
  doc: RuneDocument,
  scene: Scene,
  renderer: Pick<Renderer, "meshOf">,
  /** Scene time to begin at, frames per second and how many. */
  { start, fps, frames }: { start: number; fps: number; frames: number },
): Setup {
  const view = { width: 100, height: 100 };
  const frame: SceneFrame = sceneAt(doc, scene, start, view);
  const solids = new Map(frame.solids.map((s) => [s.id, s]));
  const notes: string[] = [];
  const bodies: PhysicsBody[] = [];
  const falling: Falling[] = [];
  const poseAt = (o: SceneObject, t: number) => ({
    position: place(objectMatrix(scene, o, t)),
    turn: times(turnAround(scene, o, t), fromDegrees(vec3At(o.rotation, t))),
  });
  for (const id of scene.objectOrder) {
    const o = scene.objects[id];
    if (!o || !isSolid(o) || !("physics" in o) || !o.physics || o.hidden) continue;
    const solid = solids.get(id);
    const mesh = solid && renderer.meshOf(frame, id, true)?.mesh;
    if (!solid || !mesh?.faceCount) continue;
    const moves = o.physics.kind === "falls";
    if (moves && o.locked) {
      notes.push(`"${o.name}" is locked.`);
      continue;
    }
    if (!angular(scene, o, start)) {
      notes.push(`"${o.name}" is in a group that is stretched or mirrored.`);
      continue;
    }
    const now = poseAt(o, start);
    const form = formOf(o, mesh, solid.matrices, now, moves);
    const body: PhysicsBody = {
      id,
      moves,
      form,
      ...now,
      bounce: o.physics.bounce ?? PHYSICS.bounce,
      friction: o.physics.friction ?? PHYSICS.friction,
      weight: o.physics.weight ?? PHYSICS.weight,
    };
    if (moves) {
      // Let go in full swing when keyframes brought it here.
      const step = 1 / fps;
      const before = poseAt(o, start - step);
      body.velocity = now.position.map(
        (v, i) => (v - (before.position[i] as number)) / step,
      ) as Vec3;
      const [x, y, z, w] = times(now.turn, back(before.turn));
      const s = w < 0 ? -1 : 1;
      body.spin = [x, y, z].map((v) => ((2 * v * s) / step) * (180 / Math.PI)) as Vec3;
      const parts = form.kind === "hulls" ? form.parts : [];
      const reach = form.kind === "ball" ? form.radius : farthest(parts);
      falling.push({
        id,
        name: o.name,
        turn: vec3At(o.rotation, start),
        reach,
        position: (o.position.keys ?? []) as Key[],
        rotation: (o.rotation.keys ?? []) as Key[],
      });
    } else if (animated(scene, o)) {
      const path = new Float32Array((frames + 1) * 7);
      for (let f = 0; f <= frames; f++) {
        const p = poseAt(o, start + f / fps);
        path.set([...p.position, ...p.turn], f * 7);
      }
      body.path = path;
    }
    bodies.push(body);
  }
  const floor = frame.ground ? frame.ground.y : null;
  if (falling.length && floor === null && !bodies.some((b) => !b.moves)) {
    notes.push("Nothing to land on. Add a floor or a body that stands.");
  }
  return { world: { bodies, fps, frames, gravity: GRAVITY, floor }, falling, notes };
}

const farthest = (parts: readonly Float32Array[]) => {
  let most = 0;
  for (const p of parts) {
    for (let i = 0; i < p.length; i += 3) {
      most = Math.max(most, Math.hypot(p[i] as number, p[i + 1] as number, p[i + 2] as number));
    }
  }
  return most;
};
const animated = (scene: Scene, o: SceneObject) =>
  [o, ...parentsOf(scene, o)].some((x) =>
    [x.position, x.rotation, x.scale].some((v) => (v.keys?.length ?? 0) > 1),
  );

/** Poses in the scene to those inside the groups around the object. */
export function inside(
  scene: Scene,
  id: string,
  poses: Float32Array,
  { start, fps }: { start: number; fps: number },
): Float32Array {
  const o = scene.objects[id];
  const parent = o?.parentId ? scene.objects[o.parentId] : undefined;
  if (!o || !parent) return poses;
  const out = new Float32Array(poses.length);
  for (let i = 0; i < poses.length; i += 7) {
    const t = start + i / 7 / fps;
    const m = objectMatrix(scene, parent, t);
    const undo = back(turnAround(scene, o, t));
    const size = Math.hypot(m[0] as number, m[1] as number, m[2] as number) || 1;
    const from = place(m);
    const p = turned(
      undo,
      [0, 1, 2].map((k) => (poses[i + k] as number) - (from[k] as number)) as Vec3,
    );
    const q = times(undo, [...poses.subarray(i + 3, i + 7)] as Quat);
    out.set([...p.map((v) => v / size), ...q], i);
  }
  return out;
}
