import type {
  Composition,
  Layer,
  Operation,
  RuneDocument,
  TransitionIn,
  TransitionKind,
  TransitionOut,
} from "@rune/document";
import {
  EASINGS,
  type EasingName,
  snapToFrame,
  type TransitionSpan,
  transitionFrom,
} from "@rune/motion";
import { playing, setOp } from "../edits.ts";
import { type Edge, neighbour, sourceLength } from "./cut.ts";

/** Transitions as an editor sees them: at the two ends of a clip, whoever carries the settings. */

export interface EdgeTransition {
  owner: Layer;
  path: "transitionIn" | "transitionOut";
  settings: TransitionIn | TransitionOut;
}

export function edgeTransition(comp: Composition, layer: Layer, edge: Edge): EdgeTransition | null {
  if (edge === "start") {
    return layer.transitionIn
      ? { owner: layer, path: "transitionIn", settings: layer.transitionIn }
      : null;
  }
  const next = Object.values(comp.layers).find(
    (l) => l.transitionIn?.from === layer.id && transitionFrom(comp, l),
  );
  if (next?.transitionIn) return { owner: next, path: "transitionIn", settings: next.transitionIn };
  return layer.transitionOut
    ? { owner: layer, path: "transitionOut", settings: layer.transitionOut }
    : null;
}

export const canTransition = (l: Layer) => l.type !== "adjustment" && l.type !== "null";

/** Settings a kind starts with. Slides come in from the right. */
const DEFAULTS: Record<TransitionKind, Partial<TransitionIn>> = {
  dissolve: {},
  dip: { color: "#000000" },
  wipe: { angle: 0, softness: 0.05 },
  slide: { angle: 180 },
  push: { angle: 180 },
};

/** Puts a transition on an edge, or changes the kind of the one there; null takes it away. */
export function setTransition(
  comp: Composition,
  layer: Layer,
  edge: Edge,
  kind: TransitionKind | null,
): Operation[] {
  if (layer.locked || !canTransition(layer)) return [];
  const here = edgeTransition(comp, layer, edge);
  if (!kind)
    return here && !here.owner.locked ? [setOp(comp, here.owner.id, here.path, undefined)] : [];
  if (here) {
    const { duration, ease } = here.settings;
    const { from, align } = here.settings as TransitionIn;
    const next = {
      kind,
      duration,
      ...(ease && { ease }),
      ...(from && { from }),
      ...(align && { align }),
      ...DEFAULTS[kind],
    };
    return [setOp(comp, here.owner.id, here.path, next)];
  }
  const other = neighbour(comp, layer, edge);
  const owner = edge === "end" && other ? other : layer;
  const from = edge === "end" ? (other ? layer : undefined) : other;
  const shortest = Math.min(layer.end - layer.start, other ? other.end - other.start : 1e9);
  const duration = Math.max(1 / comp.fps, snapToFrame(Math.min(1, shortest / 2), comp.fps));
  const path = edge === "end" && !other ? "transitionOut" : "transitionIn";
  return [
    setOp(comp, owner.id, path, {
      kind,
      duration,
      ...(from && { from: from.id }),
      ...DEFAULTS[kind],
    }),
  ];
}

export const setTransitionValue = (
  comp: Composition,
  { owner, path }: EdgeTransition,
  key: "duration" | "align" | "color" | "angle" | "softness" | "ease",
  value: unknown,
): Operation[] => [setOp(comp, owner.id, `${path}.${key}`, value)];

/** The named curve of a transition, or "custom". */
export function curveOf({ ease }: { ease?: TransitionIn["ease"] }): EasingName | "custom" {
  if (!ease) return "linear";
  const same = (a: readonly number[], b: readonly number[]) => a[0] === b[0] && a[1] === b[1];
  const found = (Object.keys(EASINGS) as EasingName[]).find(
    (name) => same(EASINGS[name].out, ease.out) && same(EASINGS[name].in, ease.in),
  );
  return found ?? "custom";
}

export const curveValue = (name: EasingName) =>
  name === "linear" ? undefined : { out: [...EASINGS[name].out], in: [...EASINGS[name].in] };

/** Seconds of footage a transition asks for beyond what the file has, on either side. */
export function shortfall(doc: RuneDocument, span: TransitionSpan): { from: number; to: number } {
  let [from, to] = [0, 0];
  const a = span.from;
  const b = span.to;
  const p = a && a.type !== "scene" ? playing(a) : null;
  if (a && p && b) {
    const until = p.offset + (span.end - a.start) * p.speed;
    from = Math.max(0, (until - sourceLength(doc, a)) / p.speed);
  }
  const q = b && b.type !== "scene" && !("loop" in b.props && b.props.loop) ? playing(b) : null;
  if (a && b && q) to = Math.max(0, b.start - span.start - q.offset / q.speed);
  const whole = (v: number) => (v < 1e-4 ? 0 : v);
  return { from: whole(from), to: whole(to) };
}
