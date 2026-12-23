import {
  type Animated,
  createTextAnimator,
  type Keyframe,
  type Operation,
  type SceneObject,
  type SceneObjectOf,
  type SceneTextAnimator,
  type Vec3,
} from "@rune/document";
import { numberAt, position3At, sceneAt, vec3At } from "@rune/motion";
import { toSceneTime } from "../../scene/bind.ts";
import { groupObjects, selectionRoots } from "../../scene/build.ts";
import { sceneOp, scenePath } from "../../scene/props.ts";
import { add, column, cross, dot, originOf } from "../../scene/view.ts";
import { idsOf, placeSpan, type Span, unitCount } from "../context.ts";
import { cycles, joinCycles, placeKeys } from "../keys.ts";
import type { ScenePreset, SceneTarget } from "../scene-types.ts";
import type { Ease, Step } from "../types.ts";

/** Movement in space: objects arriving, letters one after another, loops, and camera moves. */

const round = (v: number) => Math.round(v * 1000) / 1000 || 0;
const vec = (x: number, y: number, z: number): Vec3 => [round(x), round(y), round(z)];
const RAD = Math.PI / 180;

export const hasSurface = (o: SceneObject) =>
  o.type !== "light" && o.type !== "camera" && o.type !== "group";

/** What a preset is for: the picked objects, or everything that stands by itself. */
export function subjects(t: SceneTarget): SceneObject[] {
  const { scene } = t;
  const able = (o: SceneObject) => o.type !== "light" && o.type !== "camera" && !o.locked;
  const picked = selectionRoots(scene, t.objects ?? []).filter(able);
  if (picked.length) return picked;
  return scene.objectOrder.flatMap((id) => {
    const o = scene.objects[id];
    return o && able(o) && !o.parentId ? [o] : [];
  });
}

const animated = <V>(keys: Keyframe<V>[]): Animated<V> => ({
  v: (keys.at(-1) as Keyframe<V>).v,
  keys,
});

const write = (t: SceneTarget, id: string, path: string, value: unknown) =>
  sceneOp(t.layer, scenePath("object", id, path), value) as Operation;

// ── whole objects ───────────────────────────────────────────────────────────

interface Motion {
  /** Shares of the frame's height, added to the place. */
  position?: Step<Vec3>[];
  /** Degrees added. */
  rotation?: Step<Vec3>[];
  scale?: Step<number>[];
}

/** Puts a motion on objects. Where one moves already, a group around it carries the new motion. */
function move(t: SceneTarget, motion: Motion, spanOf: (i: number) => Span, period?: number) {
  const list = subjects(t);
  if (!list.length) return "There is no object to move";
  const now = toSceneTime(t.layer, t.time);
  const h = (t.frame ?? t.comp).height;
  const ops: Operation[] = [];
  let { scene } = t;
  list.forEach((object, i) => {
    const span = spanOf(i);
    const keys = <V, R>(steps: Step<V>[], value: (v: V) => R) =>
      animated(
        period
          ? joinCycles(
              cycles(steps, span, period).map((c) => placeKeys(c.steps, c.span, value, "end")),
              span.last,
            )
          : placeKeys(steps, span, value, "end"),
      );
    const taken = (["position", "rotation", "scale"] as const).some(
      (k) => motion[k] && object[k].keys?.length,
    );
    let on: Pick<SceneObject, "id" | "position" | "rotation" | "scale"> = object;
    if (taken) {
      const made = groupObjects(t.layer, scene, [object.id], idsOf(t));
      if (!made.id) return;
      ops.push(...made.ops);
      const added = made.ops[0]?.params as { objects: SceneObject[] };
      const group = added.objects[0] as SceneObject;
      // Its middle is the object's, so that it turns and grows around that.
      const middle = position3At(object.position, now);
      scene = { ...scene, objects: { ...scene.objects, [group.id]: group } };
      ops.push(
        write(t, group.id, "position", { v: middle }),
        write(t, object.id, "position", shifted(object.position, middle)),
      );
      on = { ...group, position: { v: middle } };
    }
    const at = position3At(on.position, now);
    const turn = vec3At(on.rotation, now);
    const size = vec3At(on.scale, now);
    if (motion.position) {
      const value = keys(motion.position, (p) => vec(...add(at, p, h)));
      ops.push(write(t, on.id, "position", value));
    }
    if (motion.rotation) {
      const value = keys(motion.rotation, (r) => vec(...add(turn, r)));
      ops.push(write(t, on.id, "rotation", value));
    }
    if (motion.scale) {
      const value = keys(motion.scale, (s) => vec(size[0] * s, size[1] * s, size[2] * s));
      ops.push(write(t, on.id, "scale", value));
    }
  });
  return ops;
}

/** The same path, seen from `origin`. Its keys are the scene's own, so they come back in its time. */
function shifted(position: SceneObject["position"], origin: Vec3) {
  const from = (v: Vec3) => vec(...add(v, origin, -1));
  return {
    v: from(position.v),
    ...(position.keys && { keys: position.keys.map((k) => ({ ...k, v: from(k.v) })) }),
  };
}

/** Several objects arrive one shortly after the other. */
const arriving =
  (duration: number, motion: Motion): ScenePreset["build"] =>
  (t) => {
    const span = placeSpan(t, "layer-in", duration);
    const gap = Math.round(0.12 * span.fps);
    const end = Math.round((span.last - span.start) * span.fps);
    return move(t, motion, (i) => {
      const late = Math.max(0, Math.min(i * gap, end - span.frames));
      return { ...span, start: span.start + late / span.fps };
    });
  };

const looping =
  (period: number, motion: Motion): ScenePreset["build"] =>
  (t) =>
    move(t, motion, () => placeSpan(t, "loop", period), period);

const OBJECTS_IN: ScenePreset[] = [
  {
    id: "3d-in-rise",
    name: "Rise",
    kind: "scene-in",
    duration: 1.3,
    build: arriving(1.3, {
      position: [
        [0, [0, -1, 0], "expoOut"],
        [1, [0, 0, 0]],
      ],
      rotation: [
        [0, [70, 0, 0], "expoOut"],
        [1, [0, 0, 0]],
      ],
    }),
  },
  {
    id: "3d-in-turn",
    name: "Turn in",
    kind: "scene-in",
    duration: 1.5,
    build: arriving(1.5, {
      rotation: [
        [0, [0, -200, 0], "expoOut"],
        [1, [0, 0, 0]],
      ],
      scale: [
        [0, 0, "expoOut"],
        [0.7, 1],
      ],
    }),
  },
  {
    id: "3d-in-depth",
    name: "From the depth",
    kind: "scene-in",
    duration: 1.4,
    build: arriving(1.4, {
      position: [
        [0, [0, 0.2, -14], "expoOut"],
        [1, [0, 0, 0]],
      ],
      rotation: [
        [0, [-35, 50, 0], "expoOut"],
        [1, [0, 0, 0]],
      ],
    }),
  },
  {
    id: "3d-in-past",
    name: "Past the camera",
    kind: "scene-in",
    duration: 1.2,
    build: arriving(1.2, {
      position: [
        [0, [0.9, -0.5, 2.4], "expoOut"],
        [1, [0, 0, 0]],
      ],
      rotation: [
        [0, [20, -80, 30], "expoOut"],
        [1, [0, 0, 0]],
      ],
    }),
  },
  {
    id: "3d-in-drop",
    name: "Drop",
    kind: "scene-in",
    duration: 1.1,
    build: arriving(1.1, {
      position: [
        [0, [0, 1.1, 0], "in"],
        [0.42, [0, 0, 0], "out"],
        [0.62, [0, 0.13, 0], "in"],
        [0.82, [0, 0, 0], "out"],
        [0.91, [0, 0.025, 0], "in"],
        [1, [0, 0, 0]],
      ],
      rotation: [
        [0, [0, 0, 16], "in"],
        [0.42, [0, 0, -4], "easy"],
        [0.82, [0, 0, 1], "easy"],
        [1, [0, 0, 0]],
      ],
    }),
  },
];

const LOOPS_3D: ScenePreset[] = [
  {
    id: "3d-loop-turntable",
    name: "Turntable",
    kind: "scene-loop",
    duration: 8,
    // One long turn after another: no pause where they meet.
    build: looping(8, {
      rotation: [
        [0, [0, 0, 0], "linear"],
        [0.5, [0, 180, 0], "linear"],
        [0.9999, [0, 360, 0], "hold"],
        [1, [0, 0, 0]],
      ],
    }),
  },
  {
    id: "3d-loop-sway",
    name: "Sway",
    kind: "scene-loop",
    duration: 5,
    build: looping(5, {
      rotation: [
        [0, [0, 0, 0], "out"],
        [0.25, [3, 24, 0], "easy"],
        [0.75, [-3, -24, 0], "in"],
        [1, [0, 0, 0]],
      ],
    }),
  },
  {
    id: "3d-loop-float",
    name: "Float",
    kind: "scene-loop",
    duration: 4,
    build: looping(4, {
      position: [
        [0, [0, 0, 0], "easy"],
        [0.5, [0, 0.045, 0], "easy"],
        [1, [0, 0, 0]],
      ],
      rotation: [
        [0, [0, 0, 0], "easy"],
        [0.5, [5, 8, 2], "easy"],
        [1, [0, 0, 0]],
      ],
    }),
  },
];

// ── letters ─────────────────────────────────────────────────────────────────

interface Letters {
  unit?: "letter" | "word";
  overlap: number;
  /** In em. */
  position?: Vec3;
  rotation?: Vec3;
  scale?: number;
  shuffle?: boolean;
}

/** One change over a long and one over a short stretch: fast first, settling late. */
function letters(name: string, duration: number, l: Letters): ScenePreset["build"] {
  return (t) => {
    const picked = new Set(t.objects ?? []);
    const texts = Object.values(t.scene.objects).filter(
      (o): o is SceneObjectOf<"text"> => o.type === "text" && !o.locked,
    );
    const chosen = texts.filter((o) => picked.has(o.id));
    const list = chosen.length ? chosen : texts;
    if (!list.length) return "There is no text in this scene";
    return list.flatMap((o) => {
      const span = placeSpan(t, "text-in", duration);
      const em = numberAt(o.size, toSceneTime(t.layer, t.time));
      const width = round(Math.min(1, l.overlap / unitCount(o.text, l.unit ?? "letter")));
      const part = (label: string, share: number, w: number): SceneTextAnimator => {
        const base = createTextAnimator({ name: label }, idsOf(t));
        const offset = placeKeys<number, number>(
          [
            [0, -width, "out"],
            [1, 1],
          ],
          span,
          round,
          "end",
        );
        return {
          id: base.id,
          name: label,
          selector: {
            unit: l.unit ?? "letter",
            shape: "ramp-up",
            start: { v: round(width - w) },
            end: { v: width },
            offset: animated(offset),
            amount: { v: 1 },
            ...(l.shuffle && { shuffle: 11 }),
          },
          ...(l.position && {
            position: { v: vec(...(l.position.map((v) => v * em * share) as unknown as Vec3)) },
          }),
          ...(l.rotation && {
            rotation: { v: vec(...(l.rotation.map((v) => v * share) as unknown as Vec3)) },
          }),
        };
      };
      const long = part(name, 0.35, width);
      const short = part(`${name} settle`, 0.65, round(width * 0.45));
      if (l.scale !== undefined) long.scale = { v: vec(l.scale, l.scale, l.scale) };
      return [withAnimators(t, o, [long, short])];
    });
  };
}

/** Selector keys are made in composition time; the scene has its own. */
function withAnimators(t: SceneTarget, text: SceneObjectOf<"text">, fresh: SceneTextAnimator[]) {
  const inScene = fresh.map((a) => {
    const { v, keys = [] } = a.selector.offset;
    const own = keys.map((k) => ({ ...k, t: toSceneTime(t.layer, k.t) }));
    return { ...a, selector: { ...a.selector, offset: { v, keys: own } } };
  });
  return write(t, text.id, "animators", [...(text.animators ?? []), ...inScene]);
}

function lettersPreset(id: string, name: string, duration: number, l: Letters): ScenePreset {
  return { id, name, kind: "scene-in", duration, needs: "text", build: letters(name, duration, l) };
}

const LETTERS_IN: ScenePreset[] = [
  lettersPreset("3d-letters-flip", "Letters flip", 1.4, {
    overlap: 5,
    rotation: [-110, 0, 0],
    position: [0, -0.5, -0.6],
    scale: 0,
  }),
  lettersPreset("3d-letters-turn", "Letters turn", 1.6, {
    overlap: 6,
    rotation: [0, 180, 0],
    scale: 0,
  }),
  lettersPreset("3d-letters-depth", "Letters from the depth", 1.6, {
    overlap: 5,
    position: [0, 0.4, -30],
    rotation: [0, 60, 0],
  }),
  lettersPreset("3d-letters-gather", "Letters gather", 2, {
    overlap: 9,
    position: [2.4, 3, 9],
    rotation: [160, -220, 90],
    scale: 0,
    shuffle: true,
  }),
];

// ── the camera ──────────────────────────────────────────────────────────────

interface Shot {
  id: string;
  eye: Vec3;
  rotation: Vec3;
  lens: number;
  /** What it looks at, and how far that is. */
  target: Vec3;
  distance: number;
  span: Span;
  camera: SceneObjectOf<"camera">;
}

/** The camera as it stands at the playhead. A move ends or begins there. */
function shot(t: SceneTarget): Shot | string {
  const { scene, layer } = t;
  const first = scene.objectOrder.find((id) => scene.objects[id]?.type === "camera");
  const camera = scene.objects[layer.props.cameraId ?? first ?? ""];
  if (camera?.type !== "camera") return "Add a camera first";
  if (camera.locked) return "The camera is locked";
  if (camera.parentId) return "The camera is inside a group: animate the group";
  const now = toSceneTime(layer, t.time);
  const { matrix } = sceneAt(t.doc, scene, now, {
    width: layer.props.width,
    height: layer.props.height,
    cameraId: camera.id,
  }).camera;
  const eye = originOf(matrix);
  const back = column(matrix, 2);
  // The point in front of it that is closest to the middle of the scene.
  const near = dot(eye, back);
  const distance = near > 1 ? near : Math.max(1, Math.hypot(...eye));
  return {
    id: camera.id,
    camera,
    eye,
    rotation: vec3At(camera.rotation, now),
    lens: numberAt(camera.lens, now),
    target: add(eye, back, -distance),
    distance,
    span: placeSpan(t, "loop", Number.POSITIVE_INFINITY),
  };
}

const turned = (v: Vec3, axis: Vec3, degrees: number): Vec3 => {
  const [c, s] = [Math.cos(degrees * RAD), Math.sin(degrees * RAD)];
  const side = cross(axis, v);
  const along = dot(axis, v) * (1 - c);
  return [0, 1, 2].map(
    (i) => (v[i] as number) * c + (side[i] as number) * s + (axis[i] as number) * along,
  ) as unknown as Vec3;
};

type Ends<V> = [V, V];
const over = <V>(s: Shot, [a, b]: Ends<V>, ease: Ease) =>
  animated(
    placeKeys<V, V>(
      [
        [0, a, ease],
        [1, b],
      ],
      s.span,
      (v) => v,
      "end",
    ),
  );

/** Nearer or further on the line it looks along: shares of the distance. */
const along =
  (from: number, to: number, ease: Ease, zoom = false): ScenePreset["build"] =>
  (t) => {
    const s = shot(t);
    if (typeof s === "string") return s;
    const place = (k: number) => vec(...add(s.target, add(s.eye, s.target, -1), k));
    const lens = (k: number) => round(Math.min(800, Math.max(8, s.lens * k)));
    return [
      write(t, s.id, "position", over(s, [place(from), place(to)], ease)),
      // The subject keeps its size while the room around it stretches.
      ...(zoom ? [write(t, s.id, "lens", over(s, [lens(from), lens(to)], ease))] : []),
    ];
  };

/** Around what it looks at, on a true arc: to the side, or up and down. */
const around =
  (way: "side" | "height", from: number, to: number, ease: Ease): ScenePreset["build"] =>
  (t) => {
    const s = shot(t);
    if (typeof s === "string") return s;
    const yaw = s.rotation[1] * RAD;
    const axis: Vec3 = way === "side" ? [0, 1, 0] : [Math.cos(yaw), 0, -Math.sin(yaw)];
    const arm = add(s.eye, s.target, -1);
    const at = (d: number) => vec(...add(s.target, turned(arm, axis, d)));
    const position = over(s, [at(from), at(to)], ease);
    const [first, last] = position.keys ?? [];
    if (first && last) {
      // One curve follows a circle closely up to a quarter turn.
      const pull = (4 / 3) * Math.tan(((to - from) * RAD) / 4);
      const handle = (d: number, k: number) =>
        vec(...(cross(axis, turned(arm, axis, d)).map((v) => v * k) as unknown as Vec3));
      Object.assign(first, { pathOut: handle(from, pull) });
      Object.assign(last, { pathIn: handle(to, -pull) });
    }
    const [x, y, z] = s.rotation;
    const look = (d: number) => (way === "side" ? vec(x, y + d, z) : vec(x + d, y, z));
    return [
      write(t, s.id, "position", position),
      // A camera that looks at an object turns by itself.
      ...(s.camera.targetId
        ? []
        : [write(t, s.id, "rotation", over(s, [look(from), look(to)], ease))]),
    ];
  };

const CAMERA_MOVES: ScenePreset[] = [
  { id: "3d-cam-push", name: "Push in", duration: 4, build: along(1.35, 1, "easy") },
  { id: "3d-cam-pull", name: "Pull out", duration: 4, build: along(0.45, 1, "easy") },
  { id: "3d-cam-drift", name: "Drift", duration: 4, build: around("side", -7, 7, "linear") },
  { id: "3d-cam-arc", name: "Arc", duration: 4, build: around("side", -48, 0, "easy") },
  { id: "3d-cam-crane", name: "Crane down", duration: 4, build: around("height", -42, 0, "easy") },
  { id: "3d-cam-dolly", name: "Dolly zoom", duration: 4, build: along(2.2, 0.55, "easy", true) },
  {
    id: "3d-cam-focus",
    name: "Pull focus",
    duration: 3,
    build: (t: SceneTarget) => {
      const s = shot(t);
      if (typeof s === "string") return s;
      const distance = over(s, [round(s.distance * 0.45), round(s.distance)], "easy");
      // `sceneOp` puts the keys into the scene's time, which it does not do deep inside a value.
      const keys = distance.keys?.map((k) => ({ ...k, t: toSceneTime(t.layer, k.t) }));
      return [
        write(t, s.id, "blur", {
          fStop: { v: s.camera.blur ? numberAt(s.camera.blur.fStop, 0) : 0.8 },
          focus: { kind: "distance", distance: { ...distance, ...(keys && { keys }) } },
        }),
      ];
    },
  },
].map((p) => ({ ...p, kind: "scene-camera" as const }));

export const SCENE_MOTION: readonly ScenePreset[] = [
  ...LETTERS_IN,
  ...OBJECTS_IN,
  ...LOOPS_3D,
  ...CAMERA_MOVES,
];
