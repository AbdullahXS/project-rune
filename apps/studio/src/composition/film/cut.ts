import type { Composition, Layer, LayerType, Operation, RuneDocument } from "@rune/document";
import { type PlayingLayer, SAME_TIME, snapToFrame, sourceRange } from "@rune/motion";
import {
  earliest,
  moveLayers,
  offsetAt,
  playing,
  removeLayers,
  runningAt,
  setOp,
  setSpan,
  shiftLayerKeys,
  simulated,
} from "../edits.ts";
import { rippleCues } from "./captions.ts";

/**
 * Edits that keep a cut together. Every layer is a clip; those that begin at or after the place of
 * the edit follow it. What spans the place, such as music or a background, stays. Locked layers
 * neither change nor move.
 */

export const CUT_TOOLS = ["select", "ripple", "roll", "slip", "slide"] as const;
export type CutTool = (typeof CUT_TOOLS)[number];
export type Edge = "start" | "end";

export interface CutResult {
  ops: Operation[];
  /** Seconds the edit really went: footage may end and another clip may stand in the way. */
  by: number;
}

const NOTHING: CutResult = { ops: [], by: 0 };
const same = (a: number, b: number) => Math.abs(a - b) < SAME_TIME;
const clean = (t: number) => Math.round(t * 1e6) / 1e6;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

const PICTURES: readonly LayerType[] = ["video", "image", "vector", "comp", "scene"];
/** Clips of one family follow each other in a cut and may not run into each other. */
const family = (l: Layer) => (PICTURES.includes(l.type) ? "picture" : l.type);
const isClip = (l: Layer) => PICTURES.includes(l.type) || l.type === "audio" || l.type === "text";

const layersOf = (comp: Composition) =>
  comp.layerOrder.flatMap((id): Layer[] => (comp.layers[id] ? [comp.layers[id] as Layer] : []));

/** Seconds of what a layer plays; without end when it loops or plays nothing. */
export function sourceLength(doc: RuneDocument, layer: Layer): number {
  if (layer.type === "video" || layer.type === "audio") {
    const asset = doc.assets[layer.props.assetId];
    if (layer.props.loop || (asset?.kind !== "video" && asset?.kind !== "audio")) {
      return Number.POSITIVE_INFINITY;
    }
    return asset.storage.duration;
  }
  if (layer.type !== "comp") return Number.POSITIVE_INFINITY;
  return doc.compositions?.[layer.props.compId]?.duration ?? Number.POSITIVE_INFINITY;
}

/** The first frame boundary after which a clip has nothing left to play, never before its end. */
function latest(doc: RuneDocument, layer: Layer, fps: number): number {
  const props = playing(layer);
  // Along a curve the last picture stands still for as long as it has to.
  if (!props || props.time) return Number.POSITIVE_INFINITY;
  const end = layer.start + (sourceLength(doc, layer) - props.offset) / props.speed;
  return Math.max(layer.end, Number.isFinite(end) ? Math.floor(end * fps + 1e-4) / fps : end);
}

const first = (layer: Layer, fps: number) =>
  layer.type === "comp" && layer.props.offset >= 0 && !layer.props.time
    ? Math.min(
        layer.start,
        Math.ceil((layer.start - layer.props.offset / layer.props.speed) * fps - 1e-4) / fps,
      )
    : earliest(layer, fps);

/** Everything that begins at or after `t` and can move. */
export const followers = (comp: Composition, t: number, not: readonly string[] = []): Layer[] =>
  layersOf(comp).filter((l) => !l.locked && l.start >= t - SAME_TIME && !not.includes(l.id));

/** How far to the left `moving` can go before one runs into a clip of its family that stays. */
export function room(
  comp: Composition,
  moving: readonly Layer[],
  not: readonly string[] = [],
): number {
  const ids = new Set([...moving.map((l) => l.id), ...not]);
  const stay = layersOf(comp).filter((l) => isClip(l) && !ids.has(l.id));
  let free = Number.POSITIVE_INFINITY;
  for (const m of moving) {
    if (!isClip(m)) continue;
    for (const s of stay) {
      if (family(s) === family(m) && s.end <= m.start + SAME_TIME) {
        free = Math.min(free, m.start - s.end);
      }
    }
  }
  return Math.max(0, free);
}

/** The clip of the same family that touches this edge. */
export function neighbour(
  comp: Composition,
  layer: Layer,
  edge: Edge,
  not: readonly string[] = [],
): Layer | undefined {
  const at = comp.layerOrder.indexOf(layer.id);
  return layersOf(comp)
    .filter(
      (l) =>
        l.id !== layer.id &&
        !l.locked &&
        !not.includes(l.id) &&
        family(l) === family(layer) &&
        (edge === "end" ? same(l.start, layer.end) : same(l.end, layer.start)),
    )
    .sort(
      (a, b) =>
        Math.abs(comp.layerOrder.indexOf(a.id) - at) - Math.abs(comp.layerOrder.indexOf(b.id) - at),
    )[0];
}

/** A new beginning that leaves what is played, and every key, where it is. */
function setStart(comp: Composition, layer: Layer, start: number, end = layer.end): Operation[] {
  const offset = same(start, layer.start) ? null : offsetAt(layer, start);
  return [
    ...setSpan(comp, layer, start, end),
    ...(offset === null ? [] : [setOp(comp, layer.id, "props.offset", offset)]),
    ...(simulated(layer) && !same(start, layer.start)
      ? [setOp(comp, layer.id, "props.prewarm", runningAt(layer, start))]
      : []),
  ];
}

const moveAll = (comp: Composition, layers: readonly Layer[], by: number) =>
  moveLayers(
    comp,
    layers.map((l) => l.id),
    by,
  );

/** Trims one edge; all that follows moves so that neither a gap nor an overlap appears. */
export function rippleTrim(
  doc: RuneDocument,
  comp: Composition,
  id: string,
  edge: Edge,
  by: number,
): CutResult {
  const layer = comp.layers[id];
  if (!layer || layer.locked) return NOTHING;
  const { fps } = comp;
  const step = snapToFrame(by, fps);
  const after = followers(comp, layer.end, [id]);
  const free = room(comp, after, [id]);
  const longest = layer.end - layer.start - 1 / fps;
  if (edge === "end") {
    const moved = clean(clamp(step, -Math.min(longest, free), latest(doc, layer, fps) - layer.end));
    if (moved === 0) return NOTHING;
    const ops = setSpan(comp, layer, layer.start, snapToFrame(layer.end + moved, fps));
    const words = rippleCues(
      comp,
      [id],
      moved < 0
        ? { gone: [{ start: layer.end + moved, end: layer.end }] }
        : { at: layer.end, by: moved },
    );
    return { ops: [...ops, ...moveAll(comp, after, moved), ...words], by: moved };
  }
  // The clip keeps its place: what is cut from its beginning is closed by itself and the rest.
  const moved = clean(clamp(step, first(layer, fps) - layer.start, Math.min(longest, free)));
  if (moved === 0) return NOTHING;
  const offset = offsetAt(layer, layer.start + moved);
  return {
    ops: [
      ...setSpan(comp, layer, layer.start, snapToFrame(layer.end - moved, fps)),
      ...(offset === null ? [] : [setOp(comp, id, "props.offset", offset)]),
      ...(simulated(layer)
        ? [setOp(comp, id, "props.prewarm", runningAt(layer, layer.start + moved))]
        : []),
      ...shiftLayerKeys(comp, layer, -moved),
      ...moveAll(comp, after, -moved),
      ...rippleCues(
        comp,
        [id],
        moved > 0
          ? { gone: [{ start: layer.start, end: layer.start + moved }] }
          : { at: layer.start, by: -moved },
      ),
    ],
    by: moved,
  };
}

/** Moves the cut between two clips: one gets longer by what the other loses. */
export function roll(
  doc: RuneDocument,
  comp: Composition,
  id: string,
  edge: Edge,
  by: number,
): CutResult {
  const layer = comp.layers[id];
  if (!layer || layer.locked) return NOTHING;
  const { fps } = comp;
  const frame = 1 / fps;
  const other = neighbour(comp, layer, edge);
  const [before, after] = edge === "end" ? [layer, other] : [other, layer];
  const at = edge === "end" ? layer.end : layer.start;
  const lo = Math.max(
    before ? before.start + frame : Number.NEGATIVE_INFINITY,
    after ? first(after, fps) : Number.NEGATIVE_INFINITY,
  );
  const hi = Math.min(
    before ? latest(doc, before, fps) : Number.POSITIVE_INFINITY,
    after ? after.end - frame : Number.POSITIVE_INFINITY,
  );
  const to = snapToFrame(clamp(at + snapToFrame(by, fps), Math.min(lo, at), Math.max(hi, at)), fps);
  if (same(to, at)) return NOTHING;
  return {
    ops: [
      ...(before ? setSpan(comp, before, before.start, to) : []),
      ...(after ? setStart(comp, after, to) : []),
    ],
    by: clean(to - at),
  };
}

/** Shows another part of the same clips; their place in the cut stays. Right shows what is earlier. */
export function slip(
  doc: RuneDocument,
  comp: Composition,
  ids: readonly string[],
  by: number,
): CutResult {
  const clips = ids.flatMap((id) => {
    const layer = comp.layers[id];
    const props = layer && !layer.locked && playing(layer);
    return props ? [{ layer: layer as Layer, props }] : [];
  });
  if (clips.length === 0) return NOTHING;
  let lo = Number.NEGATIVE_INFINITY;
  let hi = Number.POSITIVE_INFINITY;
  for (const { layer, props } of clips) {
    if (props.time) {
      const [low, high] = sourceRange(layer as PlayingLayer, layer.start, layer.end);
      lo = Math.max(lo, -Math.max(0, sourceLength(doc, layer) - high));
      hi = Math.min(hi, low);
      continue;
    }
    const spare =
      (sourceLength(doc, layer) - props.offset) / props.speed - (layer.end - layer.start);
    lo = Math.max(lo, -Math.max(0, spare));
    hi = Math.min(hi, Math.max(0, props.offset / props.speed));
  }
  const moved = clean(clamp(snapToFrame(by, comp.fps), Math.min(0, lo), Math.max(0, hi)));
  if (moved === 0) return NOTHING;
  return {
    ops: clips.map(({ layer, props }) => {
      if (!props.time) {
        const offset = clean(Math.max(0, props.offset - moved * props.speed));
        return setOp(comp, layer.id, "props.offset", offset);
      }
      const by = (v: number) => clean(Math.max(0, v - moved));
      return setOp(comp, layer.id, "props.time", {
        ...props.time,
        v: by(props.time.v),
        ...(props.time.keys && { keys: props.time.keys.map((k) => ({ ...k, v: by(k.v) })) }),
      });
    }),
    by: moved,
  };
}

/** Moves clips between their neighbours, which give way: the cut as a whole keeps its length. */
export function slide(
  doc: RuneDocument,
  comp: Composition,
  ids: readonly string[],
  by: number,
): CutResult {
  const { fps } = comp;
  const frame = 1 / fps;
  const clips = ids.flatMap((id) => {
    const layer = comp.layers[id];
    return layer && !layer.locked ? [layer] : [];
  });
  const before = new Map<string, Layer>();
  const after = new Map<string, Layer>();
  for (const clip of clips) {
    const a = neighbour(comp, clip, "start");
    const b = neighbour(comp, clip, "end");
    if (a && !ids.includes(a.id)) before.set(a.id, a);
    if (b && !ids.includes(b.id)) after.set(b.id, b);
  }
  let lo = Number.NEGATIVE_INFINITY;
  let hi = Number.POSITIVE_INFINITY;
  for (const a of before.values()) {
    lo = Math.max(lo, a.start + frame - a.end);
    hi = Math.min(hi, latest(doc, a, fps) - a.end);
  }
  for (const b of after.values()) {
    lo = Math.max(lo, first(b, fps) - b.start);
    hi = Math.min(hi, b.end - frame - b.start);
  }
  const moved = clean(clamp(snapToFrame(by, fps), Math.min(0, lo), Math.max(0, hi)));
  if (moved === 0) return NOTHING;
  const ops = moveAll(comp, clips, moved);
  for (const layer of new Map([...before, ...after]).values()) {
    // A clip between two that slide gives way on both sides.
    const start = after.has(layer.id) ? snapToFrame(layer.start + moved, fps) : layer.start;
    const end = before.has(layer.id) ? snapToFrame(layer.end + moved, fps) : layer.end;
    ops.push(...setStart(comp, layer, start, end));
  }
  return { ops, by: moved };
}

/** One edit with the tool in hand: the same for the pointer, the keys and the playhead. */
export function cut(
  doc: RuneDocument,
  comp: Composition,
  what: { tool: Exclude<CutTool, "select">; edge: Edge; id: string; ids: readonly string[] },
  by: number,
): CutResult {
  if (what.tool === "ripple") return rippleTrim(doc, comp, what.id, what.edge, by);
  if (what.tool === "roll") return roll(doc, comp, what.id, what.edge, by);
  return what.tool === "slip" ? slip(doc, comp, what.ids, by) : slide(doc, comp, what.ids, by);
}

export const BLOCKED = "Another clip is in the way";

/** Deletes clips and closes the time they took. */
export function rippleDelete(
  comp: Composition,
  ids: readonly string[],
): { ops: Operation[]; error?: string } {
  const gone = ids.flatMap((id) => {
    const layer = comp.layers[id];
    return layer && !layer.locked ? [layer] : [];
  });
  if (gone.length === 0) return { ops: [] };
  const spans: { start: number; end: number }[] = [];
  for (const { start, end } of [...gone].sort((a, b) => a.start - b.start)) {
    const last = spans.at(-1);
    if (last && start <= last.end + SAME_TIME) last.end = Math.max(last.end, end);
    else spans.push({ start, end });
  }
  /** Deleted time before `t`. */
  const before = (t: number) =>
    spans.reduce((sum, s) => sum + Math.max(0, Math.min(t, s.end) - s.start), 0);
  const names = gone.map((l) => l.id);
  const after = followers(comp, (spans[0] as { start: number }).start, names);
  const ops = after.flatMap((l) => {
    const by = before(l.start);
    return by > 0 ? moveLayers(comp, [l.id], -by) : [];
  });
  // Clips that end up over one that stayed would hide it.
  const landed = after.map((l) => ({ l, start: l.start - before(l.start) }));
  const stay = layersOf(comp).filter((l) => isClip(l) && !names.includes(l.id));
  for (const { l, start } of landed) {
    if (!isClip(l)) continue;
    const hit = stay.some((s) => {
      if (s.id === l.id || family(s) !== family(l) || s.end > l.start + SAME_TIME) return false;
      const other = landed.find((x) => x.l.id === s.id);
      return start < s.end - (other ? s.start - other.start : 0) - SAME_TIME;
    });
    if (hit) return { ops: [], error: BLOCKED };
  }
  return {
    ops: [...ops, ...rippleCues(comp, names, { gone: spans }), ...removeLayers(comp, names)],
  };
}

/** The empty time before `t` that nothing but spanning layers fills, or null. */
export function gapAt(comp: Composition, t: number): { start: number; end: number } | null {
  const all = layersOf(comp).filter((l) => !l.hidden);
  if (
    all.some(
      (l) => PICTURES.includes(l.type) && !spans(comp, l) && l.start <= t && l.end > t + SAME_TIME,
    )
  ) {
    return null;
  }
  const next = Math.min(...followers(comp, t).map((l) => l.start));
  if (!Number.isFinite(next)) return null;
  const start = Math.max(0, ...all.filter((l) => l.end <= t + SAME_TIME).map((l) => l.end));
  return next - start > SAME_TIME ? { start, end: next } : null;
}
const spans = (comp: Composition, l: Layer) => l.start <= 0 && l.end >= comp.duration - SAME_TIME;

/** Closes the gap before the picked clip, or the one under the playhead. */
export function closeGap(
  comp: Composition,
  t: number,
  picked: Layer | undefined,
): { ops: Operation[]; error?: string } {
  let gap: { start: number; end: number } | null;
  if (picked && !picked.locked) {
    const ends = layersOf(comp)
      .filter((l) => family(l) === family(picked) && l.end <= picked.start + SAME_TIME)
      .map((l) => l.end);
    gap = { start: Math.max(0, ...ends), end: picked.start };
  } else gap = gapAt(comp, t);
  if (!gap || gap.end - gap.start <= SAME_TIME) return { ops: [], error: "There is no gap here" };
  const moving = followers(comp, gap.end);
  const by = Math.min(gap.end - gap.start, room(comp, moving));
  if (by <= SAME_TIME) return { ops: [], error: BLOCKED };
  const words = rippleCues(comp, [], { gone: [{ start: gap.end - by, end: gap.end }] });
  return { ops: [...moveAll(comp, moving, -by), ...words] };
}

/** The composition ends where its last clip ends. */
export function endAtLastClip(comp: Composition): Operation[] {
  const end = snapToFrame(Math.max(0, ...layersOf(comp).map((l) => l.end)), comp.fps);
  return end > 0 && !same(end, comp.duration)
    ? [{ type: "composition.update", params: { compositionId: comp.id, set: { duration: end } } }]
    : [];
}
