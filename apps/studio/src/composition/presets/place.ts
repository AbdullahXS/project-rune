import {
  type Animated,
  createLayer,
  type Keyframe,
  type Layer,
  type Operation,
  type TextAnimator,
  type Vec2,
} from "@rune/document";
import { numberAt, positionAt, vecAt } from "@rune/motion";
import { nextName, setOp } from "../edits.ts";
import { idsOf, type Target } from "./context.ts";
import type { Plan } from "./types.ts";

/**
 * Writes a plan into a layer without taking anything away: keys already there stay as they are,
 * and what would collide with them goes onto a controller that carries the layer.
 */

export type Placed = { ops: Operation[]; skipped: string[] };

type Track = Plan["tracks"][number];
type Value = number | [number, number];

const EPSILON = 1e-4;

function combine(on: Track["on"], own: Value, change: Value): Value {
  if (on === "position") {
    const [a, b] = own as Vec2;
    const [x, y] = change as Vec2;
    return [round(a + x), round(b + y)];
  }
  if (on === "scale") {
    const [a, b] = own as Vec2;
    const [x, y] = change as Vec2;
    return [round(a * x), round(b * y)];
  }
  if (on === "rotation") return round((own as number) + (change as number));
  return round(Math.min(1, Math.max(0, (own as number) * (change as number))));
}

const round = (v: number) => Math.round(v * 10000) / 10000;

const identity = (on: Track["on"], change: Value) =>
  on === "position"
    ? (change as Vec2).every((v) => Math.abs(v) < 1e-6)
    : on === "scale"
      ? (change as Vec2).every((v) => Math.abs(v - 1) < 1e-6)
      : Math.abs((change as number) - (on === "opacity" ? 1 : 0)) < 1e-6;

const heldAt = (on: Track["on"], anim: Animated<Value>, t: number): Value =>
  on === "position"
    ? positionAt(anim as Animated<Vec2>, t)
    : on === "scale"
      ? vecAt(anim as Animated<Vec2>, t)
      : numberAt(anim as Animated<number>, t);

/**
 * The property's animation with the track's keys in it, or null when that would disturb what is
 * there. New keys may stand before or after the old ones, joined by a stretch that does not move.
 */
function merged(track: Track, anim: Animated<Value>): Animated<Value> | null {
  const first = track.keys[0];
  const last = track.keys.at(-1);
  if (!first || !last) return anim;
  const old = anim.keys ?? [];
  const after = old.length > 0 && old.every((k) => k.t < first.t - EPSILON);
  const before = old.length > 0 && old.every((k) => k.t > last.t + EPSILON);
  if (old.length && !(after && identity(track.on, first.v))) {
    if (!(before && identity(track.on, last.v))) return null;
  }
  // The value the preset changes: what the layer holds where the two meet.
  const rest = heldAt(track.on, anim, identity(track.on, last.v) ? last.t : first.t);
  const keys = track.keys.map((k) => ({ ...k, v: combine(track.on, rest, k.v) }));
  const all = before ? [...keys, ...old] : [...old, ...keys];
  return { v: anim.v, keys: all as Keyframe<Value>[] };
}

/** A whole-text animator standing in for layer opacity, which already moves by itself. */
function opacityAnimator(t: Target, track: Track, name: string): TextAnimator {
  return {
    id: idsOf(t)("x"),
    name,
    selector: {
      unit: "line",
      start: { v: 0 },
      end: { v: 1 },
      offset: { v: 0 },
      amount: {
        v: 1 - (track.keys.at(-1)?.v as number),
        keys: track.keys.map((k) => ({
          ...(k as Keyframe<number>),
          v: Math.min(1, Math.max(-1, round(1 - (k.v as number)))),
        })),
      },
      shape: "square",
    },
    opacity: { v: 0 },
  };
}

function controllerFor(t: Target, tracks: Track[]): Operation[] {
  const { comp, layer } = t;
  const at = tracks[0]?.keys.find((k) => k)?.t ?? layer.start;
  const pivot = positionAt(layer.transform.position, at);
  const controller = createLayer(comp, "null", {
    ids: idsOf(t),
    name: nextName(comp, `${layer.name} motion`.slice(0, 120)),
    start: layer.start,
    end: layer.end,
    ...(layer.parentId && { parentId: layer.parentId }),
    transform: { anchor: { v: pivot }, position: { v: pivot } },
  }) as Layer;
  for (const track of tracks) {
    const own: Value = track.on === "position" ? pivot : track.on === "scale" ? [1, 1] : 0;
    const keys = track.keys.map((k) => ({ ...k, v: combine(track.on, own, k.v) }));
    Object.assign(controller.transform, { [track.on]: { v: own, keys } });
  }
  return [
    {
      type: "layer.add",
      params: {
        compositionId: comp.id,
        layers: [controller],
        index: comp.layerOrder.indexOf(layer.id) + 1,
      },
    },
    setOp(comp, layer.id, "parentId", controller.id),
  ];
}

export function placePlan(plan: Plan, t: Target, name: string): Placed {
  const { comp, layer } = t;
  const set = (path: string, value: unknown) => setOp(comp, layer.id, path, value);
  const ops: Operation[] = [];
  const skipped: string[] = [];
  const animators = [...plan.animators];

  const carried: Track[] = [];
  const geometry = plan.tracks.filter((track) => track.on !== "opacity");
  const anims = geometry.map((track) =>
    merged(track, layer.transform[track.on] as Animated<Value>),
  );
  // Either every part of the movement fits onto the layer, or all of it rides on a controller.
  if (anims.some((a) => a === null)) carried.push(...geometry);
  else {
    for (const [i, track] of geometry.entries()) {
      ops.push(set(`transform.${track.on}`, anims[i]));
    }
  }
  for (const track of plan.tracks) {
    if (track.on !== "opacity") continue;
    const anim = merged(track, layer.transform.opacity as Animated<Value>);
    if (anim) ops.push(set("transform.opacity", anim));
    else if (layer.type === "text") animators.push(opacityAnimator(t, track, name));
    else skipped.push("Opacity is already animated");
  }
  if (carried.length) ops.push(...controllerFor(t, carried));

  if (animators.length && layer.type === "text") {
    const list = [...(layer.props.animators ?? [])];
    const room = Math.max(0, 32 - list.length);
    if (animators.length > room) skipped.push("The layer has 32 animators already");
    else ops.push(set("props.animators", [...list, ...animators]));
  }
  if (plan.effects.length) {
    if (layer.effects.length + plan.effects.length > 64) {
      skipped.push("The layer has 64 effects already");
    } else ops.push(set("effects", [...layer.effects, ...plan.effects]));
  }
  if (layer.type === "shape") {
    let applied = false;
    for (const [key, value] of Object.entries(plan.shape)) {
      const old: object | string | null | undefined =
        layer.props[key as "trim" | "dash" | "wiggle" | "repeat" | "fill"];
      const keyed = (v: unknown) => typeof v === "object" && v !== null && "keys" in v;
      if (old && (keyed(old) || Object.values(old).some(keyed))) {
        skipped.push(`The ${key} is already animated`);
        continue;
      }
      ops.push(set(`props.${key}`, value));
      applied ||= key !== "fill";
    }
    if (applied && plan.outline) {
      if (layer.props.stroke === null) ops.push(set("props.stroke", { v: "#ffffff" }));
      if (layer.props.strokeWidth.v <= 0 && !layer.props.strokeWidth.keys) {
        ops.push(set("props.strokeWidth", { v: 8 }));
      }
    }
  }
  return { ops, skipped };
}
