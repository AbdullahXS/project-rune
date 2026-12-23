import type { LayerOf, Scene, SceneObject, Vec2, Vec3 } from "@rune/document";
import { objectMatrix, position3At } from "@rune/motion";
import type { Renderer } from "@rune/render";
import type { PointerEvent as ReactPointerEvent } from "react";
import { writeValue } from "../edits.ts";
import { round } from "../geometry.ts";
import { drag } from "../gesture.ts";
import { propAt, valueAt } from "../properties.ts";
import type { Session } from "../session.ts";
import type { StageModel } from "../stage-model.ts";
import { sceneOf, toSceneTime } from "./bind.ts";
import { scenePath } from "./props.ts";
import {
  across,
  add,
  alongAxis,
  column,
  cross,
  dot,
  intoSpace,
  onPlane,
  originOf,
  parentOf,
  type Ray,
  rayAt,
  type SceneSight,
  sightOf,
  sizeAt,
  toComp,
  turnAxes,
  turnBetween,
  unit,
} from "./view.ts";

/** Handles, boxes and marks of a scene's objects, drawn over the stage in screen pixels. */

export interface SceneStage {
  session: Session;
  model: StageModel;
  layer: LayerOf<"scene">;
  /** Composition pixels under a pointer event. */
  pointer(e: { clientX: number; clientY: number }): Vec2;
}
type Probe = Pick<Renderer, "pick" | "boxOf">;
type Channel = "position" | "rotation" | "scale";

/** Lengths on screen, in pixels. */
const ARM = 76;
const RING = 62;
const AXES = ["x", "y", "z"] as const;
const LABELS = ["X", "Y", "Z"];
const ZERO: Vec3 = [0, 0, 0];

const locked = (scene: Scene, o: SceneObject): boolean => {
  const seen = new Set<string>();
  for (let at: SceneObject | undefined = o; at && !seen.has(at.id); ) {
    if (at.locked) return true;
    seen.add(at.id);
    at = at.parentId ? scene.objects[at.parentId] : undefined;
  }
  return false;
};

/** Picked objects that move by themselves: not locked, and not inside another picked one. */
function movable(scene: Scene, ids: readonly string[]): SceneObject[] {
  return ids.flatMap((id) => {
    const o = scene.objects[id];
    if (!o || locked(scene, o)) return [];
    const seen = new Set<string>([id]);
    let parent = o.parentId;
    while (parent && !seen.has(parent)) {
      if (ids.includes(parent)) return [];
      seen.add(parent);
      parent = scene.objects[parent]?.parentId;
    }
    return [o];
  });
}

/** What a drag needs to know, all of it from the moment the drag began. */
function grip(stage: SceneStage) {
  const { session, model, layer } = stage;
  const scene = sceneOf(layer);
  const sight = sightOf(model.frame(layer.id));
  if (!scene || !sight || layer.locked) return null;
  const at = toSceneTime(layer, model.time);
  const doc = session.editor.getState().doc;
  const value = (o: SceneObject, channel: Channel) => {
    const prop = propAt(layer, scenePath("object", o.id, channel));
    return prop ? (valueAt(doc, prop, model.time) as Vec3) : null;
  };
  const write = (o: SceneObject, channel: Channel, v: Vec3) =>
    writeValue(
      session.comp(),
      { layerId: layer.id, path: scenePath("object", o.id, channel) },
      model.time,
      v,
    );
  return { scene, sight, at, value, write };
}
type Grip = NonNullable<ReturnType<typeof grip>>;
type Ops = ReturnType<Grip["write"]>;

function run(
  stage: SceneStage,
  e: ReactPointerEvent,
  label: string,
  move: (ray: Ray, ev: PointerEvent) => Ops,
  onClick?: () => void,
) {
  const { session, pointer } = stage;
  const sight = sightOf(stage.model.frame(stage.layer.id));
  if (!sight) return;
  e.preventDefault();
  e.stopPropagation();
  session.view.getState().play(false);
  const open = session.begin(label);
  drag(e, {
    move(ev) {
      const ray = rayAt(sight, pointer(ev));
      if (ray) open.update(move(ray, ev));
    },
    end(moved) {
      if (moved) open.commit();
      else {
        open.cancel();
        onClick?.();
      }
    },
    cancel: () => open.cancel(),
  });
}

/** Moves the picked objects by a step in the scene, each in the space of its own group. */
function moveBy({ scene, at, value, write }: Grip, ids: readonly string[], step: Vec3): Ops {
  return movable(scene, ids).flatMap((o) => {
    const start = value(o, "position");
    const d = intoSpace(parentOf(scene, o, at), step);
    if (!start || !d) return [];
    // An axis that did not move keeps its exact value.
    const next = start.map((v, i) => {
      const by = d[i] as number;
      return Math.abs(by) < 0.005 ? v : round(v + by, 2);
    }) as Vec3;
    return write(o, "position", next);
  });
}

/** Drags the picked objects across the view, as by hand. */
export function dragObjects(stage: SceneStage, e: ReactPointerEvent, onClick?: () => void) {
  const held = grip(stage);
  const { objects } = stage.session.view.getState();
  const primary = held?.scene.objects[objects.at(-1) ?? ""];
  if (!held || !primary) return;
  const { sight } = held;
  const origin = originOf(objectMatrix(held.scene, primary, held.at));
  const facing = column(sight.frame.camera.matrix, 2);
  const first = rayAt(sight, stage.pointer(e));
  const from = first && onPlane(first, origin, facing);
  if (!from) return;
  run(
    stage,
    e,
    "Move",
    (ray, ev) => {
      const to = onPlane(ray, origin, facing);
      if (!to) return [];
      let step = add(to, from, -1);
      if (ev.shiftKey) {
        // The nearest scene axis only.
        const i = step.reduce(
          (best, v, k) => (Math.abs(v) > Math.abs(step[best] ?? 0) ? k : best),
          0,
        );
        step = ZERO.with(i, step[i] as number) as Vec3;
      }
      return moveBy(held, objects, step);
    },
    onClick,
  );
}

/** Picks what is under the pointer. False when nothing is there. */
export function pickObject(stage: SceneStage, probe: Probe, e: ReactPointerEvent): boolean {
  const { session, model, layer, pointer } = stage;
  const sight = sightOf(model.frame(layer.id));
  const ray = sight && rayAt(sight, pointer(e));
  const id = sight && ray && probe.pick(sight.frame, ray);
  const view = session.view.getState();
  const scene = sceneOf(layer);
  if (!id || !scene?.objects[id]) {
    if (!e.shiftKey && view.objects.length) view.set({ objects: [], material: null });
    return false;
  }
  select(session, id, e.shiftKey);
  return true;
}

function select(session: Session, id: string, more: boolean) {
  const view = session.view.getState();
  const rest = view.objects.filter((o) => o !== id);
  const on = view.objects.includes(id);
  view.set({
    keys: [],
    material: null,
    objects: more ? (on ? rest : [...rest, id]) : on ? [...rest, id] : [id],
  });
}

const line = (a: Vec2 | null, b: Vec2 | null) => a && b && `M${a.join(" ")}L${b.join(" ")}`;

export function SceneOverlay({
  stage,
  probe,
  at,
  zoom,
}: {
  stage: SceneStage;
  probe: Probe | null;
  /** Composition pixels to screen pixels. */
  at(p: Vec2): Vec2;
  zoom: number;
}) {
  const { session, model, layer } = stage;
  const scene = sceneOf(layer);
  const sight = sightOf(model.frame(layer.id));
  if (!scene || !sight) return null;
  const view = session.view.getState();
  const now = toSceneTime(layer, model.time);
  const { objects } = view;
  const show = (p: Vec3) => {
    const c = toComp(sight, p);
    return c && at(c);
  };
  const primary = scene.objects[objects.at(-1) ?? ""];
  const through = layer.props.cameraId;

  return (
    <g>
      {Object.values(scene.objects).map((o) => {
        if (o.hidden || (o.type !== "light" && o.type !== "camera" && o.type !== "group"))
          return null;
        // The camera looked through is not in the picture.
        if (o.id === through && !view.orbit) return null;
        const m = objectMatrix(scene, o, now);
        const p = show(originOf(m));
        if (!p) return null;
        const ahead = unit(column(m, 2));
        const reach = 34 / Math.max(1e-6, sizeAt(sight, originOf(m)) * zoom);
        const aim =
          o.type === "group" || (o.type === "light" && o.light === "point")
            ? null
            : line(p, show(add(originOf(m), ahead, -reach)));
        return (
          <g
            key={o.id}
            className="ov-mark"
            data-type={o.type}
            data-picked={objects.includes(o.id) || undefined}
            data-testid={`mark-${o.name}`}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              select(session, o.id, e.shiftKey);
              if (!e.shiftKey) dragObjects(stage, e);
            }}
          >
            {aim ? <path d={aim} /> : null}
            <circle cx={p[0]} cy={p[1]} r={10} className="ov-grab" />
            {o.type === "camera" ? (
              <path d={`M${p[0] - 7} ${p[1] - 4.5}h9v9h-9zM${p[0] + 2} ${p[1] - 1}l5 -3v8l-5 -3`} />
            ) : o.type === "light" ? (
              <>
                <circle cx={p[0]} cy={p[1]} r={3.5} />
                <path
                  d={[0, 1, 2, 3, 4, 5, 6, 7]
                    .map((i) => {
                      const [s, c] = [Math.sin((i * Math.PI) / 4), Math.cos((i * Math.PI) / 4)];
                      return `M${p[0] + c * 5.5} ${p[1] + s * 5.5}L${p[0] + c * 8} ${p[1] + s * 8}`;
                    })
                    .join("")}
                />
              </>
            ) : (
              <path d={`M${p[0] - 5} ${p[1]}h10M${p[0]} ${p[1] - 5}v10`} />
            )}
          </g>
        );
      })}
      {objects.map((id) => {
        const box = probe?.boxOf(sight.frame, id);
        const o = scene.objects[id];
        if (!box || !o) return null;
        const m = objectMatrix(scene, o, now);
        const corner = (i: number) =>
          show(
            add(
              add(
                add(originOf(m), column(m, 0), i & 1 ? box.max[0] : box.min[0]),
                column(m, 1),
                i & 2 ? box.max[1] : box.min[1],
              ),
              column(m, 2),
              i & 4 ? box.max[2] : box.min[2],
            ),
          );
        const ends = [0, 1, 2, 3, 4, 5, 6, 7].map(corner);
        const d = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) =>
          [1, 2, 4].flatMap((bit) =>
            i & bit ? [] : (line(ends[i] as Vec2 | null, ends[i | bit] as Vec2 | null) ?? []),
          ),
        );
        return <path key={id} d={d.join("")} className="ov-box" data-testid="object-box" />;
      })}
      {primary ? <PositionPath stage={stage} object={primary} show={show} /> : null}
      {primary && !layer.locked && !locked(scene, primary) ? (
        <Handles stage={stage} object={primary} sight={sight} show={show} zoom={zoom} />
      ) : null}
    </g>
  );
}

/** The way an animated object takes, with a dot per frame. */
function PositionPath({
  stage: { session, model, layer },
  object,
  show,
}: {
  stage: SceneStage;
  object: SceneObject;
  show(p: Vec3): Vec2 | null;
}) {
  const scene = sceneOf(layer);
  const keys = object.position.keys ?? [];
  const [first, last] = [keys[0], keys.at(-1)];
  if (!scene || !first || !last || first === last) return null;
  const step = layer.props.speed / model.comp.fps;
  const count = Math.max(1, Math.min(240, Math.round((last.t - first.t) / step)));
  const place = (p: Vec3, t: number) => {
    const m = parentOf(scene, object, t);
    return show(
      add(add(add(originOf(m), column(m, 0), p[0]), column(m, 1), p[1]), column(m, 2), p[2]),
    );
  };
  const dots = Array.from({ length: count + 1 }, (_, i) => {
    const t = first.t + ((last.t - first.t) * i) / count;
    return place(position3At(object.position, t), t);
  });
  const path = scenePath("object", object.id, "position");
  const times = propAt(layer, path)?.anim?.keys ?? [];
  const picked = session.view.getState().keys;
  return (
    <g>
      <path
        d={dots.flatMap((p, i) => line(dots[i - 1] ?? null, p) ?? []).join("")}
        className="ov-motion"
      />
      {dots.map((p, i) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: dots are positions in time order
        p ? <circle key={i} cx={p[0]} cy={p[1]} r={1.25} className="ov-dot" /> : null,
      )}
      {keys.map((key, i) => {
        const p = place(key.v, key.t);
        const t = times[i]?.t;
        if (!p || t === undefined) return null;
        const on = picked.some((k) => k.path === path && Math.abs(k.t - t) < 1e-4);
        return (
          <rect
            key={key.t}
            x={p[0] - 3.5}
            y={p[1] - 3.5}
            width={7}
            height={7}
            className="ov-key"
            data-picked={on || undefined}
            onPointerDown={(e) => {
              e.stopPropagation();
              const view = session.view.getState();
              view.selectKeys([{ layerId: layer.id, path, t }], e.shiftKey);
              view.setTime(t);
            }}
          />
        );
      })}
    </g>
  );
}

function Handles({
  stage,
  object,
  sight,
  show,
  zoom,
}: {
  stage: SceneStage;
  object: SceneObject;
  sight: SceneSight;
  show(p: Vec3): Vec2 | null;
  zoom: number;
}) {
  const { session, pointer } = stage;
  const held = grip(stage);
  const { tool, objects } = session.view.getState();
  if (!held) return null;
  const { scene, at, value, write } = held;
  const parent = parentOf(scene, object, at);
  const world = objectMatrix(scene, object, at);
  const origin = originOf(world);
  const middle = show(origin);
  const size = sizeAt(sight, origin) * zoom;
  if (!middle || !(size > 0)) return null;
  const facing = column(sight.frame.camera.matrix, 2);
  const start = (e: ReactPointerEvent) => rayAt(sight, pointer(e));
  const sizeless = object.type === "light" || object.type === "camera";

  const centre = (onPointerDown: (e: ReactPointerEvent) => void) => (
    <circle
      cx={middle[0]}
      cy={middle[1]}
      r={5}
      className="ov-handle ov-centre"
      data-testid="scene-centre"
      onPointerDown={onPointerDown}
    />
  );

  if (tool === "rotate") {
    const rotation = value(object, "rotation");
    if (!rotation) return null;
    const axes = turnAxes(parent, rotation);
    const radius = RING / size;
    // A camera that follows an object only rolls.
    const rolls = object.type === "camera" && object.targetId;
    const turn = (e: ReactPointerEvent, i: number, axis: Vec3) => {
      const first = start(e);
      if (!first) return;
      let last = first;
      let total = 0;
      // From the edge there is no angle to read, so the pointer's way along the ring counts.
      const way = unit(cross(axis, facing));
      const flat = turnBetween(first, first, origin, axis) === null;
      const begin = onPlane(first, origin, facing);
      run(stage, e, "Rotate", (ray, ev) => {
        if (flat) {
          const to = onPlane(ray, origin, facing);
          if (to && begin) total = ((dot(add(to, begin, -1), way) / radius) * 180) / Math.PI;
        } else {
          total += turnBetween(last, ray, origin, axis) ?? 0;
          last = ray;
        }
        const raw = (rotation[i] as number) + total;
        const next = ev.shiftKey ? Math.round(raw / 15) * 15 : round(raw, 2);
        return write(object, "rotation", rotation.with(i, next) as Vec3);
      });
    };
    return (
      <g className="ov-gizmo">
        {axes.map((own, i) => {
          if (rolls && i !== 2) return null;
          const axis = rolls ? facing : own;
          const [u, v] = across(axis);
          const front: string[] = [];
          const back: string[] = [];
          let before: Vec2 | null = null;
          for (let k = 0; k <= 72; k++) {
            const a = (k / 72) * 2 * Math.PI;
            const d = add(add(ZERO, u, Math.cos(a)), v, Math.sin(a));
            const p = show(add(origin, d, radius));
            const part = line(before, p);
            // The half behind the object is drawn faintly.
            if (part) (dot(d, facing) >= -0.02 ? front : back).push(part);
            before = p;
          }
          const name = AXES[i] as string;
          return (
            <g key={name} data-axis={name}>
              <path d={back.join("")} className="ov-behind" />
              <path d={front.join("")} />
              <path
                d={front.join("")}
                className="ov-reach"
                data-testid={`scene-rotate-${name}`}
                onPointerDown={(e) => turn(e, i, axis)}
              />
            </g>
          );
        })}
      </g>
    );
  }

  if (tool === "scale" && !sizeless) {
    const scale = value(object, "scale");
    if (!scale) return null;
    const axes = [0, 1, 2].map((i) => {
      const a = unit(column(world, i));
      return dot(a, a) > 0.5 ? a : unit(column(parent, i));
    });
    return (
      <g className="ov-gizmo">
        {axes.map((axis, i) => {
          const end = show(add(origin, axis, ARM / size));
          if (!end || Math.hypot(end[0] - middle[0], end[1] - middle[1]) < 10) return null;
          const name = AXES[i] as string;
          return (
            <g key={name} data-axis={name}>
              <path d={line(middle, end) as string} />
              <rect
                x={end[0] - 4.5}
                y={end[1] - 4.5}
                width={9}
                height={9}
                className="ov-tip"
                data-testid={`scene-scale-${name}`}
                onPointerDown={(e) => {
                  const first = start(e);
                  const from = first && alongAxis(first, origin, axis);
                  if (!from) return;
                  run(stage, e, "Scale", (ray) => {
                    const to = alongAxis(ray, origin, axis);
                    if (to === null) return [];
                    const next = round((scale[i] as number) * (to / from), 4);
                    return write(object, "scale", scale.with(i, next) as Vec3);
                  });
                }}
              />
            </g>
          );
        })}
        {centre((e) => {
          const x = e.clientX;
          run(stage, e, "Scale", (_, ev) => {
            const k = Math.exp((ev.clientX - x) / 150);
            return write(object, "scale", scale.map((s) => round(s * k, 4)) as Vec3);
          });
        })}
      </g>
    );
  }

  // Position belongs to the group, so its axes are the group's: one arrow changes one value.
  const axes = [0, 1, 2].map((i) => unit(column(parent, i))) as [Vec3, Vec3, Vec3];
  return (
    <g className="ov-gizmo">
      {[0, 1, 2].map((skip) => {
        const [i, j] = [0, 1, 2].filter((k) => k !== skip) as [number, number];
        const [a, b] = [axes[i] as Vec3, axes[j] as Vec3];
        const normal = unit(cross(a, b));
        if (Math.abs(dot(normal, facing)) < 0.15) return null;
        const p = (s: number, t: number) =>
          show(add(add(origin, a, (s * ARM) / size), b, (t * ARM) / size));
        const quad = [p(0.22, 0.22), p(0.42, 0.22), p(0.42, 0.42), p(0.22, 0.42)];
        if (quad.some((q) => !q)) return null;
        const name = AXES[skip] as string;
        return (
          <polygon
            key={name}
            data-axis={name}
            className="ov-plane"
            points={quad.map((q) => (q as Vec2).join(",")).join(" ")}
            data-testid={`scene-plane-${name}`}
            onPointerDown={(e) => {
              const first = start(e);
              const from = first && onPlane(first, origin, normal);
              if (!from) return;
              run(stage, e, "Move", (ray) => {
                const to = onPlane(ray, origin, normal);
                return to ? moveBy(held, objects, add(to, from, -1)) : [];
              });
            }}
          />
        );
      })}
      {axes.map((axis, i) => {
        const end = show(add(origin, axis, ARM / size));
        if (!end) return null;
        const [dx, dy] = [end[0] - middle[0], end[1] - middle[1]];
        const length = Math.hypot(dx, dy);
        // An axis that points at the viewer cannot be dragged.
        if (length < 10) return null;
        const [ux, uy] = [dx / length, dy / length];
        const name = AXES[i] as string;
        return (
          <g key={name} data-axis={name}>
            <path d={line(middle, end) as string} />
            <path
              className="ov-tip"
              d={`M${end[0] + ux * 9} ${end[1] + uy * 9}L${end[0] - uy * 4.5} ${end[1] + ux * 4.5}L${end[0] + uy * 4.5} ${end[1] - ux * 4.5}Z`}
            />
            <text x={end[0] + ux * 18} y={end[1] + uy * 18}>
              {LABELS[i]}
            </text>
            <path
              d={line(middle, [end[0] + ux * 9, end[1] + uy * 9]) as string}
              className="ov-reach"
              data-testid={`scene-move-${name}`}
              onPointerDown={(e) => {
                const first = start(e);
                const from = first && alongAxis(first, origin, axis);
                if (from === null) return;
                run(stage, e, "Move", (ray) => {
                  const to = alongAxis(ray, origin, axis);
                  return to === null ? [] : moveBy(held, objects, add(ZERO, axis, to - from));
                });
              }}
            />
          </g>
        );
      })}
      {centre((e) => dragObjects(stage, e))}
    </g>
  );
}
