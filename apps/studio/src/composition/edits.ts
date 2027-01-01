import {
  type Animated,
  type Composition,
  copyLayers,
  type IdFactory,
  type Keyframe,
  type Layer,
  type LayerOf,
  type Operation,
} from "@rune/document";
import {
  EASINGS,
  type EasingName,
  easeKeys,
  holdKeys,
  isAnimated,
  keyAt,
  removeKeys,
  SAME_TIME,
  setKey,
  setValue,
  shiftKeys,
  snapToFrame,
} from "@rune/motion";
import { animOf, layerProps, type Prop, propAt, worthKeeping } from "./properties.ts";
import { sceneSetOp, splitScenePath } from "./scene/props.ts";
import type { KeyRef, PropRef } from "./view-store.ts";

/** Editing as lists of operations. Nothing here changes a document. */

export const setOp = (
  comp: Pick<Composition, "id"> & Partial<Pick<Composition, "layers">>,
  layerId: string,
  path: string,
  value: unknown,
): Operation =>
  sceneSetOp(comp, layerId, path, value) ?? {
    type: "layer.set",
    params: {
      compositionId: comp.id,
      layerId,
      path,
      ...(value !== undefined && { value }),
    },
  };

const layerOf = (comp: Composition, id: string) => comp.layers[id];

function withProp(
  comp: Composition,
  ref: PropRef,
  change: (anim: Animated<unknown>, prop: Prop) => Animated<unknown> | null,
): Operation[] {
  const layer = layerOf(comp, ref.layerId);
  const prop = layer && propAt(layer, ref.path);
  if (!prop || prop.locked) return [];
  const next = change(animOf(prop), prop);
  if (!next) return [];
  return [setOp(comp, ref.layerId, ref.path, worthKeeping(prop, next))];
}

/** A value typed or dragged: a key at `t` when the property is animated. */
export const writeValue = (comp: Composition, ref: PropRef, t: number, v: unknown) =>
  withProp(comp, ref, (anim) => setValue(anim, snapToFrame(t, comp.fps), v));

/** The keyframe button: adds a key at `t`, or removes the one there. */
export const toggleKey = (comp: Composition, ref: PropRef, t: number, current: unknown) =>
  withProp(comp, ref, (anim) => {
    const at = snapToFrame(t, comp.fps);
    return keyAt(anim, at) ? removeKeys(anim, [at]) : setKey(anim, at, current);
  });

/** The stopwatch: starts animating at `t`, or drops every key and keeps what is shown. */
export const toggleAnimation = (comp: Composition, ref: PropRef, t: number, current: unknown) =>
  withProp(comp, ref, (anim) =>
    isAnimated(anim)
      ? { v: current, ...(anim.expr && { expr: anim.expr }) }
      : setKey(anim, snapToFrame(t, comp.fps), current),
  );

interface KeyGroup {
  ref: PropRef;
  times: number[];
}

export function groupKeys(keys: readonly KeyRef[]): KeyGroup[] {
  const groups = new Map<string, KeyGroup>();
  for (const k of keys) {
    const id = `${k.layerId} ${k.path}`;
    let group = groups.get(id);
    if (!group) {
      group = { ref: { layerId: k.layerId, path: k.path }, times: [] };
      groups.set(id, group);
    }
    group.times.push(k.t);
  }
  return [...groups.values()];
}

const eachGroup = (
  comp: Composition,
  keys: readonly KeyRef[],
  change: (anim: Animated<unknown>, times: number[]) => Animated<unknown>,
): Operation[] =>
  groupKeys(keys).flatMap(({ ref, times }) => withProp(comp, ref, (a) => change(a, times)));

export const deleteKeys = (comp: Composition, keys: readonly KeyRef[]) =>
  eachGroup(comp, keys, removeKeys);

/** Keys moved by whole frames. Returns the operations and where the keys are afterwards. */
export function moveKeys(comp: Composition, keys: readonly KeyRef[], delta: number) {
  const step = snapToFrame(delta, comp.fps);
  const moved = keys.map((k) => ({ ...k, t: Math.round((k.t + step) * 1e6) / 1e6 }));
  return {
    ops: step === 0 ? [] : eachGroup(comp, keys, (a, times) => shiftKeys(a, times, step)),
    keys: moved,
    delta: step,
  };
}

export const easeSelected = (comp: Composition, keys: readonly KeyRef[], name: EasingName) =>
  eachGroup(comp, keys, (a, times) => easeKeys(a, times, EASINGS[name]));

export const holdSelected = (comp: Composition, keys: readonly KeyRef[], hold: boolean) =>
  eachGroup(comp, keys, (a, times) => holdKeys(a, times, hold));

export interface KeyClip {
  /** Times are relative to the earliest copied key. */
  entries: { layerId: string; path: string; keys: Keyframe<unknown>[] }[];
}

export function copyKeys(comp: Composition, keys: readonly KeyRef[]): KeyClip | null {
  if (keys.length === 0) return null;
  const from = Math.min(...keys.map((k) => k.t));
  const entries = groupKeys(keys).flatMap(({ ref, times }) => {
    const layer = layerOf(comp, ref.layerId);
    const prop = layer && propAt(layer, ref.path);
    const found = times
      .sort((a, b) => a - b)
      .flatMap((t) => {
        const key = prop?.anim && keyAt(prop.anim, t);
        return key ? [{ ...structuredClone(key), t: key.t - from }] : [];
      });
    return found.length ? [{ ...ref, keys: found }] : [];
  });
  return { entries };
}

/**
 * Pastes at `t`. With one source layer the keys go onto every target layer that has the same
 * property; otherwise back where they came from.
 */
export function pasteKeys(
  comp: Composition,
  clip: KeyClip,
  t: number,
  targets: readonly string[],
): { ops: Operation[]; keys: KeyRef[] } {
  const ops: Operation[] = [];
  const keys: KeyRef[] = [];
  const sources = new Set(clip.entries.map((e) => e.layerId));
  for (const entry of clip.entries) {
    const onto = sources.size === 1 && targets.length ? targets : [entry.layerId];
    for (const layerId of onto) {
      const layer = layerOf(comp, layerId);
      const prop = layer && propAt(layer, entry.path);
      if (!prop) continue;
      let anim = animOf(prop);
      for (const { t: offset, v, ...rest } of entry.keys) {
        const at = snapToFrame(t + offset, comp.fps);
        anim = setKey(anim, at, v, rest);
        keys.push({ layerId, path: entry.path, t: at });
      }
      ops.push(setOp(comp, layerId, entry.path, anim));
    }
  }
  return { ops, keys };
}

// ── layers ────────────────────────────────────────────────────────────────────

/** Start and end together, in the order that never leaves the layer ending before it starts. */
export function setSpan(comp: Composition, layer: Layer, start: number, end: number): Operation[] {
  const ops = [
    ...(start === layer.start ? [] : [setOp(comp, layer.id, "start", start)]),
    ...(end === layer.end ? [] : [setOp(comp, layer.id, "end", end)]),
  ];
  return start >= layer.end ? ops.reverse() : ops;
}

/** Every key of a layer by the same time. A scene keeps its own time and starts with its layer. */
export const shiftLayerKeys = (comp: Composition, layer: Layer, by: number): Operation[] =>
  layerProps(layer).flatMap((p) => {
    if (splitScenePath(p.path)) return [];
    const times = p.anim?.keys?.map((k) => k.t);
    return p.anim && times ? [setOp(comp, layer.id, p.path, shiftKeys(p.anim, times, by))] : [];
  });

/** Moves layers in time, their keys with them. */
export function moveLayers(comp: Composition, ids: readonly string[], delta: number): Operation[] {
  const step = snapToFrame(delta, comp.fps);
  if (step === 0) return [];
  return ids.flatMap((id) => {
    const layer = layerOf(comp, id);
    if (!layer || layer.locked) return [];
    const snap = (t: number) => snapToFrame(t, comp.fps);
    return [
      ...setSpan(comp, layer, snap(layer.start + step), snap(layer.end + step)),
      ...shiftLayerKeys(comp, layer, step),
    ];
  });
}

/** Layers with a time of their own: footage, sound, nested compositions, scenes and subtitles. */
export const playing = (
  layer: Layer,
): { offset: number; speed: number; time?: Animated<number> | undefined } | null =>
  layer.type === "captions"
    ? { offset: layer.props.offset, speed: 1 }
    : layer.type === "video" ||
        layer.type === "audio" ||
        layer.type === "comp" ||
        layer.type === "scene"
      ? layer.props
      : null;

export const simulated = (layer: Layer): layer is LayerOf<"particles"> | LayerOf<"fluid"> =>
  layer.type === "particles" || layer.type === "fluid";

/** How long particles or smoke have been running at `t`, so that a cut there changes nothing. */
export const runningAt = (layer: Layer, t: number) =>
  simulated(layer)
    ? Math.max(0, Math.round(((layer.props.prewarm ?? 0) + t - layer.start) * 1e6) / 1e6)
    : 0;

/** The place in the file or composition that plays at `t`, so a cut there changes nothing. */
export function offsetAt(layer: Layer, t: number): number | null {
  const props = playing(layer);
  // A curve already says so for every moment.
  if (!props || props.time) return null;
  return Math.round((props.offset + (t - layer.start) * props.speed) * 1e6) / 1e6;
}

/**
 * Moves one end of each layer to `t`; at least one frame stays. What a layer plays stays where it
 * is: trimming uncovers or hides it, and cannot uncover what is before the start of a file.
 */
export function trimLayers(
  comp: Composition,
  ids: readonly string[],
  edge: "start" | "end",
  t: number,
): Operation[] {
  const frame = 1 / comp.fps;
  const at = snapToFrame(t, comp.fps);
  return ids.flatMap((id) => {
    const layer = layerOf(comp, id);
    if (!layer || layer.locked) return [];
    const next =
      edge === "start"
        ? Math.max(
            earliest(layer, comp.fps),
            Math.min(at, snapToFrame(layer.end - frame, comp.fps)),
          )
        : Math.max(at, snapToFrame(layer.start + frame, comp.fps));
    if (edge === "end") return setSpan(comp, layer, layer.start, next);
    const offset = next === layer.start ? null : offsetAt(layer, next);
    return [
      ...setSpan(comp, layer, next, layer.end),
      ...(offset === null ? [] : [setOp(comp, id, "props.offset", offset)]),
      ...(simulated(layer) ? [setOp(comp, id, "props.prewarm", runningAt(layer, next))] : []),
    ];
  });
}

export function earliest(layer: Layer, fps: number): number {
  const props = playing(layer);
  if (!props || props.time || layer.type === "comp" || layer.type === "scene")
    return Number.NEGATIVE_INFINITY;
  const first = layer.start - props.offset / props.speed;
  return Math.min(layer.start, Math.ceil(first * fps - 1e-4) / fps);
}

/** Cuts layers in two at `t`. Nothing changes on screen or in the sound. */
export function splitLayers(
  comp: Composition,
  ids: readonly string[],
  t: number,
  makeId?: IdFactory,
): { ops: Operation[]; ids: string[] } {
  const at = snapToFrame(t, comp.fps);
  const made: string[] = [];
  const later: Operation[] = [];
  // From the top down, so that adding one does not move the places of those still to come.
  const ops = [...comp.layerOrder].reverse().flatMap((id): Operation[] => {
    const layer = layerOf(comp, id);
    if (!layer || !ids.includes(id) || layer.locked) return [];
    if (at <= layer.start + SAME_TIME || at >= layer.end - SAME_TIME) return [];
    const [second] = copyLayers([layer], makeId) as [Layer];
    second.start = at;
    const offset = offsetAt(layer, at);
    if (offset !== null) (second.props as { offset: number }).offset = offset;
    if (simulated(second)) second.props.prewarm = runningAt(layer, at);
    const media = second.type === "video" || second.type === "audio";
    if (media) second.props.fadeIn = 0;
    // How the clip comes stays with the first half, how it goes with the second.
    delete second.transitionIn;
    for (const l of Object.values(comp.layers)) {
      if (l.transitionIn?.from === id)
        later.push(setOp(comp, l.id, "transitionIn.from", second.id));
    }
    made.push(second.id);
    return [
      ...(layer.transitionOut ? [setOp(comp, id, "transitionOut", undefined)] : []),
      setOp(comp, id, "end", at),
      ...(media ? [setOp(comp, id, "props.fadeOut", 0)] : []),
      {
        type: "layer.add",
        params: {
          compositionId: comp.id,
          layers: [second],
          index: comp.layerOrder.indexOf(id) + 1,
        },
      },
    ];
  });
  // The cut-off halves exist only once all are added; a clip that was cut too keeps its beginning.
  return { ops: [...ops, ...later], ids: made };
}

export function duplicateLayers(
  comp: Composition,
  ids: readonly string[],
  makeId?: IdFactory,
): { ops: Operation[]; ids: string[] } {
  const sources = comp.layerOrder.filter((id) => ids.includes(id));
  if (sources.length === 0) return { ops: [], ids: [] };
  const copies = copyLayers(
    sources.map((id) => comp.layers[id] as Layer),
    makeId,
  );
  for (const copy of copies) copy.name = nextName(comp, copy.name);
  const top = Math.max(...sources.map((id) => comp.layerOrder.indexOf(id)));
  return {
    ops: [
      { type: "layer.add", params: { compositionId: comp.id, layers: copies, index: top + 1 } },
    ],
    ids: copies.map((c) => c.id),
  };
}

/** "Title" → "Title 2", skipping names in use. */
export function nextName(comp: Composition, name: string): string {
  const taken = new Set(Object.values(comp.layers).map((l) => l.name));
  if (!taken.has(name)) return name;
  const base = name.replace(/ \d+$/, "");
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`.slice(0, 120);
}

export const removeLayers = (comp: Composition, ids: readonly string[]): Operation[] => {
  const gone = ids.filter((id) => comp.layers[id] && !comp.layers[id]?.locked);
  return gone.length
    ? [{ type: "layer.remove", params: { compositionId: comp.id, layerIds: gone } }]
    : [];
};

/** Moves the chosen layers one step up (+1) or down (-1) in the stack. */
export function nudgeLayers(comp: Composition, ids: readonly string[], by: 1 | -1): Operation[] {
  const chosen = comp.layerOrder.filter((id) => ids.includes(id));
  if (chosen.length === 0) return [];
  const first = comp.layerOrder.indexOf(chosen[0] as string);
  const rest = comp.layerOrder.length - chosen.length;
  const index = Math.max(0, Math.min(rest, first + by));
  return [{ type: "layer.move", params: { compositionId: comp.id, layerIds: chosen, index } }];
}

/** Every time something happens on these layers: keys, starts and ends. For J, K and snapping. */
export function eventTimes(layers: readonly Layer[], keysOnly = false): number[] {
  const times: number[] = [];
  for (const layer of layers) {
    if (!keysOnly) times.push(layer.start, layer.end);
    for (const p of layerProps(layer)) for (const k of p.anim?.keys ?? []) times.push(k.t);
  }
  times.sort((a, b) => a - b);
  return times.filter((t, i) => i === 0 || t - (times[i - 1] as number) > SAME_TIME);
}
