import type { LayerOf, Scene, SceneObject, Vec2, Vec3 } from "@rune/document";
import { objectMatrix } from "@rune/motion";
import type { Renderer } from "@rune/render";
import type { PointerEvent as ReactPointerEvent } from "react";
import { writeValue } from "../edits.ts";
import { round } from "../geometry.ts";
import { drag } from "../gesture.ts";
import { propAt, valueAt } from "../properties.ts";
import type { Session } from "../session.ts";
import type { StageModel } from "../stage-model.ts";
import { sceneOf, toSceneTime } from "./bind.ts";
import { aimRotation } from "./build.ts";
import { scenePath } from "./props.ts";
import {
  add,
  column,
  intoSpace,
  onPlane,
  originOf,
  parentOf,
  type Ray,
  rayAt,
  sightOf,
  sizeAt,
  turnedBy,
  turnVector,
} from "./view.ts";

/** What dragging objects of a scene does to them. */

export interface SceneStage {
  session: Session;
  model: StageModel;
  layer: LayerOf<"scene">;
  /** Composition pixels under a pointer event. */
  pointer(e: { clientX: number; clientY: number }): Vec2;
  /** Composition pixels to pixels of the stage. */
  screen(p: Vec2): Vec2;
}
export type Probe = Pick<Renderer, "pick" | "boxOf" | "meet">;
type Channel = "position" | "rotation" | "scale";

export const locked = (scene: Scene, o: SceneObject): boolean => {
  const seen = new Set<string>();
  for (let at: SceneObject | undefined = o; at && !seen.has(at.id); ) {
    if (at.locked) return true;
    seen.add(at.id);
    at = at.parentId ? scene.objects[at.parentId] : undefined;
  }
  return false;
};

/** Picked objects that move by themselves: not locked, and not inside another picked one. */
export function movable(scene: Scene, ids: readonly string[]): SceneObject[] {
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
export function grip(stage: SceneStage) {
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
export type Grip = NonNullable<ReturnType<typeof grip>>;
export type Ops = ReturnType<Grip["write"]>;

/** Ctrl or Shift turns the steps on, or off where they are on already. */
export const stepped = (stage: SceneStage, ev: PointerEvent) =>
  (ev.ctrlKey || ev.metaKey || ev.shiftKey) !== stage.session.view.getState().snap;

/** Units a step has at a point: round numbers, as fine as a pixel shows, or a clear step. */
export function stepAt(stage: SceneStage, held: Grip, point: Vec3, coarse: boolean): number {
  const [a, b] = [stage.screen([0, 0]), stage.screen([1, 0])];
  const pixel =
    1 / Math.max(1e-9, sizeAt(held.sight, point) * Math.hypot(b[0] - a[0], b[1] - a[1]));
  if (!coarse) return 10 ** Math.floor(Math.log10(pixel));
  const least = pixel * 8;
  const ten = 10 ** Math.floor(Math.log10(least));
  return ([1, 2, 5, 10].find((k) => k * ten >= least) ?? 10) * ten;
}
/** A change that ends on a multiple of the step. */
export const settled = (from: number, by: number, step: number) =>
  Math.round((from + by) / step) * step - from;

const said = (n: number) => {
  const v = round(n, Math.abs(n) < 10 ? 2 : 1);
  return `${v < 0 ? "−" : "+"}${Math.abs(v)}`;
};
/** A step in words: only the directions it goes in. */
export const words = (step: Vec3) =>
  step.flatMap((v, i) => (Math.abs(v) < 0.005 ? [] : `${"XYZ"[i]} ${said(v)}`)).join("  ") || "0";

/** Drags one handle: every move rewrites the change from where it began, and all is one step. */
export function run(
  stage: SceneStage,
  e: ReactPointerEvent,
  what: { label: string; handle: string },
  move: (ray: Ray, ev: PointerEvent) => { ops: Ops; text: string } | null,
  onClick?: () => void,
) {
  const { session, pointer } = stage;
  const sight = sightOf(stage.model.frame(stage.layer.id));
  if (!sight) return;
  e.preventDefault();
  e.stopPropagation();
  const view = session.view.getState();
  view.play(false);
  view.set({ hover: null });
  const open = session.begin(what.label);
  const done = () => session.view.getState().set({ live: null });
  drag(e, {
    move(ev) {
      const at = pointer(ev);
      const ray = rayAt(sight, at);
      const next = ray && move(ray, ev);
      if (!next) return;
      open.update(next.ops);
      session.view
        .getState()
        .set({ live: { text: next.text, at: stage.screen(at), handle: what.handle } });
    },
    end(moved) {
      done();
      if (moved) open.commit();
      else {
        open.cancel();
        onClick?.();
      }
    },
    cancel() {
      done();
      open.cancel();
    },
  });
}

/** Moves the picked objects by a step in the scene, each in the space of its own group. */
export function moveBy({ scene, at, value, write }: Grip, ids: readonly string[], step: Vec3): Ops {
  return movable(scene, ids).flatMap((o) => {
    const start = value(o, "position");
    const d = intoSpace(parentOf(scene, o, at), step);
    if (!start || !d) return [];
    // An axis that did not move keeps its exact value.
    const next = start.map((v, i) => {
      const by = d[i] as number;
      return Math.abs(by) < 1e-4 ? v : round(v + by, 3);
    }) as Vec3;
    return write(o, "position", next);
  });
}

/** Turns the picked objects together around a point of the scene. */
export function turnBy(
  held: Grip,
  roots: readonly SceneObject[],
  pivot: Vec3,
  axis: Vec3,
  degrees: number,
): Ops {
  const { scene, at, value, write } = held;
  return roots.flatMap((o) => {
    const parent = parentOf(scene, o, at);
    const rotation = value(o, "rotation");
    const start = value(o, "position");
    if (!rotation || !start) return [];
    const from = add(originOf(objectMatrix(scene, o, at)), pivot, -1);
    const step = intoSpace(parent, add(turnVector(from, axis, degrees), from, -1));
    const next = turnedBy(parent, rotation, axis, degrees).map((v) => round(v, 2)) as Vec3;
    const moves = step && Math.hypot(...step) > 1e-4;
    return [
      ...write(o, "rotation", next),
      ...(moves ? write(o, "position", add(start, step).map((v) => round(v, 3)) as Vec3) : []),
    ];
  });
}

/** Grows the picked objects together, away from a point of the scene. */
export function growBy(held: Grip, roots: readonly SceneObject[], pivot: Vec3, by: Vec3): Ops {
  const { scene, at, value, write } = held;
  const even = by[0] === by[1] && by[1] === by[2];
  return roots.flatMap((o) => {
    const scale = value(o, "scale");
    const start = value(o, "position");
    if (!start) return [];
    const from = add(originOf(objectMatrix(scene, o, at)), pivot, -1);
    const step = even
      ? intoSpace(parentOf(scene, o, at), from.map((v) => v * (by[0] - 1)) as Vec3)
      : null;
    const moves = step && Math.hypot(...step) > 1e-4;
    const sizeless = o.type === "light" || o.type === "camera";
    return [
      ...(scale && !sizeless
        ? write(o, "scale", scale.map((s, i) => round(s * (by[i] as number), 4)) as Vec3)
        : []),
      ...(moves ? write(o, "position", add(start, step).map((v) => round(v, 3)) as Vec3) : []),
    ];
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
    { label: "Move", handle: "centre" },
    (ray, ev) => {
      const to = onPlane(ray, origin, facing);
      if (!to) return null;
      let step = add(to, from, -1);
      if (ev.shiftKey) {
        // The nearest scene axis only.
        const most = step.reduce(
          (best, v, k) => (Math.abs(v) > Math.abs(step[best] ?? 0) ? k : best),
          0,
        );
        step = ([0, 0, 0] as Vec3).with(most, step[most] as number) as Vec3;
      }
      const coarse = (ev.ctrlKey || ev.metaKey) !== stage.session.view.getState().snap;
      const size = stepAt(stage, held, origin, coarse);
      const noise = size * 0.25;
      step = step.map((v, i) =>
        Math.abs(v) < noise ? 0 : settled(origin[i] as number, v, size),
      ) as Vec3;
      return { ops: moveBy(held, objects, step), text: words(step) };
    },
    onClick,
  );
}

export function select(session: Session, id: string, more: boolean) {
  const view = session.view.getState();
  const rest = view.objects.filter((o) => o !== id);
  const on = view.objects.includes(id);
  view.set({
    keys: [],
    material: null,
    objects: more ? (on ? rest : [...rest, id]) : on ? [...rest, id] : [id],
  });
}

/** Where a light or camera looks at now: the first thing, the floor, or as far as the middle. */
export function aimedAt(stage: SceneStage, probe: Probe | null, o: SceneObject): Vec3 | null {
  const scene = sceneOf(stage.layer);
  const sight = sightOf(stage.model.frame(stage.layer.id));
  if (!scene || !sight) return null;
  const m = objectMatrix(scene, o, toSceneTime(stage.layer, stage.model.time));
  const from = originOf(m);
  const back = column(m, 2);
  const size = Math.hypot(...back) || 1;
  const ray: Ray = { from, direction: back.map((v) => -v / size) as Vec3 };
  const hit = probe?.meet(sight.frame, ray)?.point;
  if (hit) return hit;
  const y = sight.frame.ground?.y;
  const floor = y === undefined ? null : onPlane(ray, [0, y, 0], [0, 1, 0]);
  const reach = Math.max(1, Math.hypot(...from));
  if (floor && Math.hypot(...add(floor, from, -1)) < reach * 4) return floor;
  return add(from, ray.direction, reach);
}

/** Turns a light or camera to whatever is under the pointer. */
export function dragAim(
  stage: SceneStage,
  probe: Probe | null,
  e: ReactPointerEvent,
  o: SceneObject,
) {
  const held = grip(stage);
  const start = held && aimedAt(stage, probe, o);
  if (!held || !start) return;
  const { scene, sight, at } = held;
  const parent = parentOf(scene, o, at);
  const local = (p: Vec3) => intoSpace(parent, add(p, originOf(parent), -1));
  const eye = local(originOf(objectMatrix(scene, o, at)));
  const facing = column(sight.frame.camera.matrix, 2);
  const y = sight.frame.ground?.y ?? 0;
  const room = Math.hypot(...add(start, sight.frame.camera.matrix.slice(12, 15) as Vec3, -1)) * 6;
  run(stage, e, { label: `Aim ${o.name}`, handle: "aim" }, (ray) => {
    const floor = onPlane(ray, [0, y, 0], [0, 1, 0]);
    const near = floor && Math.hypot(...add(floor, ray.from, -1)) < room ? floor : null;
    const hit = probe?.meet(sight.frame, ray);
    const to = hit?.point ?? near ?? onPlane(ray, start, facing);
    const target = to && local(to);
    if (!target || !eye) return null;
    const name = hit && scene.objects[hit.id]?.name;
    return { ops: held.write(o, "rotation", aimRotation(eye, target)), text: name ?? "Floor" };
  });
}
