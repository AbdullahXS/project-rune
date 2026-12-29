import type {
  Animated,
  Composition,
  Layer,
  LayerOf,
  Operation,
  RuneDocument,
} from "@rune/document";
import { type PlayingLayer, SAME_TIME, snapToFrame, sourceTime } from "@rune/motion";
import { moveLayers, setOp, setSpan } from "../edits.ts";
import { mapCues } from "./captions.ts";
import { followers, room, sourceLength } from "./cut.ts";
import { type Camera, camerasFollow } from "./multicam.ts";

/**
 * The speed of a clip in stretches: each lasts for a while and goes through its source at one
 * speed, 0 standing still and below 0 running backwards. One begins where the one before it ends,
 * so there is never a jump. In the project this is one animated value, the second of the source.
 */
export interface Stretch {
  /** Seconds of the composition. */
  length: number;
  speed: number;
}
export interface Speeds {
  /** Second of the source where the clip begins. */
  from: number;
  list: Stretch[];
}

export type RampLayer = LayerOf<"video"> | LayerOf<"audio"> | LayerOf<"comp">;
export const canRamp = (layer: Layer | undefined): layer is RampLayer =>
  layer?.type === "video" || layer?.type === "audio" || layer?.type === "comp";

export const STILL = 1;
export const SLOWEST = 0.01;
export const FASTEST = 100;
const clean = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
const isStill = (s: Stretch) => Math.abs(s.speed) < 1e-4;

/** Moments inside the clip at which one stretch ends and the next begins. */
function marks(layer: RampLayer): number[] {
  const { start, end } = layer;
  const inside = (layer.props.time?.keys ?? [])
    .map((k) => k.t)
    .filter((t) => t > start + SAME_TIME && t < end - SAME_TIME);
  return [start, ...inside, end];
}

export function speedsOf(layer: RampLayer): Speeds {
  const at = marks(layer);
  const place = at.map((t) => sourceTime(layer, t));
  return {
    from: place[0] as number,
    list: at.slice(1).map((t, i) => {
      const length = t - (at[i] as number);
      return { length, speed: ((place[i + 1] as number) - (place[i] as number)) / length };
    }),
  };
}

export const lengthOf = ({ list }: Speeds) => list.reduce((sum, s) => sum + s.length, 0);

/** Second of the source where each stretch begins, and where the last one ends. */
export function places({ from, list }: Speeds): number[] {
  const out = [from];
  for (const s of list) out.push((out.at(-1) as number) + s.length * s.speed);
  return out;
}

export const isRamped = (layer: RampLayer) => layer.props.time !== undefined;
/** The change from one speed to the next takes the stretches' whole length instead of a moment. */
export const isSmooth = (layer: RampLayer) =>
  (layer.props.time?.keys ?? []).some((k) => k.out !== undefined || k.in !== undefined);

/** The speeds as a curve over composition time, from `start` on. */
export function curveOf(speeds: Speeds, start: number, smooth: boolean, length: number) {
  const { list } = speeds;
  const place = places(speeds);
  const times = [start];
  for (const s of list) times.push((times.at(-1) as number) + s.length);
  /** Speed at each mark: the slower of its two sides, and none where the direction turns. */
  const through = place.map((_, i) => {
    const [a, b] = [list[i - 1]?.speed, list[i]?.speed];
    if (a === undefined || b === undefined) return (a ?? b) as number;
    return a * b <= 0 ? 0 : Math.sign(a) * Math.min(Math.abs(a), Math.abs(b));
  });
  type Key = NonNullable<Animated<number>["keys"]>[number];
  const keys = place.map((v, i): Key => {
    const key: Key = { t: clean(times[i] as number), v: clean(Math.max(0, v)) };
    if (!smooth) return key;
    // A handle over a third of the time, as steep as the speed there: the curve flows through.
    const handle = (s: Stretch | undefined) =>
      s && !isStill(s) ? (through[i] as number) / (3 * s.speed) : null;
    const [before, after] = [handle(list[i - 1]), handle(list[i])];
    if (before !== null) key.in = [0.666667, clean(1 - before)];
    if (after !== null) key.out = [0.333333, clean(after)];
    return key;
  });
  // Beyond its ends the clip would go on as it does there, so that it can be made longer.
  const reach = (at: number, v: number, speed: number, way: -1 | 1): Key | null => {
    if (Math.abs(speed) < 1e-4) return null;
    const goal = speed * way > 0 ? length : 0;
    if (!Number.isFinite(goal)) return null;
    const time = Math.min(3600, (goal - v) / speed / way) * way;
    if (Math.abs(time) < 0.001) return null;
    const t = Math.min(36000, Math.max(-3600, at + time));
    return { t: clean(t), v: clean(Math.max(0, v + (t - at) * speed)) };
  };
  const [first, last] = [list[0] as Stretch, list.at(-1) as Stretch];
  const before = reach(times[0] as number, place[0] as number, first.speed, -1);
  const after = reach(times.at(-1) as number, place.at(-1) as number, last.speed, 1);
  return {
    v: keys[0]?.v ?? 0,
    keys: [...(before ? [before] : []), ...keys, ...(after ? [after] : [])],
  };
}

/** Stretches cut where the source ends, before its first moment or after its last. */
function within(speeds: Speeds, length: number, frame: number): { speeds: Speeds; kept: number[] } {
  const list: Stretch[] = [];
  const kept: number[] = [];
  let at = Math.min(length, Math.max(0, speeds.from));
  for (const [i, s] of speeds.list.entries()) {
    const left = s.speed > 0 ? (length - at) / s.speed : s.speed < 0 ? at / -s.speed : s.length;
    const long = Math.min(s.length, left);
    if (long < frame / 2) continue;
    list.push({ ...s, length: long });
    kept.push(i);
    at += long * s.speed;
  }
  return { speeds: { from: Math.min(length, Math.max(0, speeds.from)), list }, kept };
}

export interface RampResult {
  ops: Operation[];
  problem?: string;
}

/**
 * Gives a clip new speeds. It gets as long as they take; what follows it moves along, subtitles over
 * it stay with the words. `origin` names for each new stretch the old one it was, or null.
 */
export function putSpeeds(
  doc: RuneDocument,
  comp: Composition,
  layer: RampLayer,
  next: Speeds,
  options: { smooth?: boolean; origin?: (number | null)[]; was?: Speeds } = {},
): RampResult {
  if (layer.locked) return { ops: [] };
  const { fps } = comp;
  const smooth = options.smooth ?? isSmooth(layer);
  const length = sourceLength(doc, layer);
  const cut = within(next, length, 1 / fps);
  const { list, from } = cut.speeds;
  const [only] = list;
  if (!only) return { ops: [], problem: "Nothing of the clip would be left" };
  const total = lengthOf(cut.speeds);
  const end = Math.max(
    layer.start + 1 / fps,
    // Never past the last moment of the source; half a frame may stay unseen.
    Math.floor((layer.start + total) * fps + 1e-3) / fps,
  );
  const plain = list.length === 1 && only.speed >= SLOWEST;
  const time = plain ? undefined : curveOf(cut.speeds, layer.start, smooth, length);
  const by = clean(snapToFrame(end, fps) - layer.end);
  const after = followers(comp, layer.end, [layer.id]);
  // Clips on other tracks may leave no room to close up; then a gap stays.
  const moves = by > 0 || room(comp, after, [layer.id]) >= -by - SAME_TIME;
  const ops: Operation[] = [
    ...setSpan(comp, layer, layer.start, snapToFrame(end, fps)),
    ...(plain
      ? [
          setOp(comp, layer.id, "props.offset", clean(from)),
          setOp(comp, layer.id, "props.speed", clean(only.speed)),
        ]
      : []),
    ...(time || layer.props.time ? [setOp(comp, layer.id, "props.time", time)] : []),
    // Round and round and along a curve at once is nothing anyone can follow.
    ...(time && layer.type !== "comp" && layer.props.loop
      ? [setOp(comp, layer.id, "props.loop", undefined)]
      : []),
    ...(moves && by !== 0
      ? moveLayers(
          comp,
          after.map((l) => l.id),
          by,
        )
      : []),
  ];
  const was = options.was ?? speedsOf(layer);
  const origin = cut.kept.map((i) => (options.origin ? (options.origin[i] ?? null) : i));
  const made = { ...layer, props: { ...layer.props, ...(time && { time }) } } as RampLayer;
  if (!time) {
    delete made.props.time;
    made.props.offset = from;
    made.props.speed = only.speed;
  }
  const map = follow(layer, was, made, cut.speeds, origin);
  ops.push(
    ...mapCues(comp, [layer.id], (t, last) => {
      if (t < layer.start + (last ? SAME_TIME : -SAME_TIME)) return t;
      if (t > layer.end + (last ? SAME_TIME : -SAME_TIME)) return moves ? t + by : t;
      return map(t, last);
    }),
  );
  if (layer.type === "video") {
    const now = { ...made, end: snapToFrame(end, fps) } as Camera;
    ops.push(...camerasFollow(comp, layer, now, moves ? by : 0));
  }
  return { ops };
}

/** Where a moment of the clip is after its speeds changed: at the same place of the same stretch. */
function follow(
  old: PlayingLayer & Layer,
  was: Speeds,
  made: PlayingLayer & Layer,
  now: Speeds,
  origin: readonly (number | null)[],
): (t: number, last: boolean) => number {
  const begins = (speeds: Speeds, start: number) => {
    const out = [start];
    for (const s of speeds.list) out.push((out.at(-1) as number) + s.length);
    return out;
  };
  const [before, after] = [begins(was, old.start), begins(now, made.start)];
  return (t, last) => {
    const edge = last ? SAME_TIME : -SAME_TIME;
    const found = was.list.findIndex((_, n) => t < (before[n + 1] as number) + edge);
    const i = found < 0 ? was.list.length - 1 : found;
    const [a, b] = [before[i] as number, before[i + 1] as number];
    const n = origin.indexOf(i);
    if (n < 0) {
      // Its stretch is gone: to where the next one that stayed begins.
      const next = origin.findIndex((o) => o !== null && o > i);
      return (next < 0 ? after.at(-1) : after[next]) as number;
    }
    const [c, d] = [after[n] as number, after[n + 1] as number];
    const [s, e] = [was.list[i] as Stretch, now.list[n] as Stretch];
    if (isStill(s) || isStill(e)) return c + ((t - a) / (b - a)) * (d - c);
    const place = sourceTime(old, t);
    const [p, q] = [sourceTime(made, c + 1e-7), sourceTime(made, d - 1e-7)];
    if ((place - p) * (place - q) > 0) return Math.abs(place - p) < Math.abs(place - q) ? c : d;
    let [lo, hi] = [c, d];
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      if (sourceTime(made, mid) < place === q > p) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
}

/** Which stretch plays at `t`, and how long it has. */
export function stretchAt(layer: RampLayer, t: number): { index: number; into: number } | null {
  if (t < layer.start - SAME_TIME || t >= layer.end - SAME_TIME) return null;
  let left = t - layer.start;
  for (const [index, s] of speedsOf(layer).list.entries()) {
    if (left < s.length - SAME_TIME) return { index, into: Math.max(0, left) };
    left -= s.length;
  }
  return null;
}

/** Two stretches out of one at `t`, or null at the edge of one. Nothing changes on screen. */
function divided(layer: RampLayer, t: number): { speeds: Speeds; index: number } | null {
  const found = stretchAt(layer, t);
  if (!found) return null;
  const { from, list } = speedsOf(layer);
  const { index, into } = found;
  if (into < SAME_TIME) return { speeds: { from, list }, index };
  const s = list[index] as Stretch;
  // Along a smooth change the halves differ in speed.
  const place = places({ from, list })[index] as number;
  const first = (sourceTime(layer, t) - place) / into;
  const rest = s.length - into;
  const second = (s.speed * s.length - first * into) / rest;
  return {
    speeds: {
      from,
      list: [
        ...list.slice(0, index),
        { length: into, speed: first },
        { length: rest, speed: second },
        ...list.slice(index + 1),
      ],
    },
    index: index + 1,
  };
}

/** From `t` on the clip can have another speed. */
export function splitSpeed(
  doc: RuneDocument,
  comp: Composition,
  layer: RampLayer,
  t: number,
): RampResult {
  const at = snapToFrame(t, comp.fps);
  const cut = divided(layer, at);
  if (!cut || cut.speeds.list.length === speedsOf(layer).list.length) {
    return { ops: [], problem: "Put the playhead inside the clip" };
  }
  return putSpeeds(doc, comp, layer, cut.speeds, { was: cut.speeds });
}

/** The picture at `t` stands for a second, then the clip goes on. */
export function freezeAt(
  doc: RuneDocument,
  comp: Composition,
  layer: RampLayer,
  t: number,
): RampResult {
  const cut = divided(layer, snapToFrame(t, comp.fps));
  if (!cut) return { ops: [], problem: "Put the playhead inside the clip" };
  const { from, list } = cut.speeds;
  const next = [...list];
  next.splice(cut.index, 0, { length: STILL, speed: 0 });
  const origin = list.map((_, i): number | null => i);
  origin.splice(cut.index, 0, null);
  return putSpeeds(doc, comp, layer, { from, list: next }, { was: cut.speeds, origin });
}

/**
 * Another speed for one stretch. It keeps its part of the source and takes as long as that needs.
 * Turned round, it runs back over what came before, and what follows goes on from there.
 */
export function setStretchSpeed(
  doc: RuneDocument,
  comp: Composition,
  layer: RampLayer,
  index: number,
  speed: number,
): RampResult {
  const speeds = speedsOf(layer);
  const old = speeds.list[index];
  if (!old) return { ops: [] };
  const size = Math.abs(speed);
  const wanted = size < 1e-4 ? 0 : Math.sign(speed) * Math.min(FASTEST, Math.max(SLOWEST, size));
  const way = Math.abs(old.length * old.speed);
  // Out of a standstill and into one the time stays.
  const length = isStill(old) || wanted === 0 ? old.length : way / Math.abs(wanted);
  const list = speeds.list.with(index, { length, speed: wanted });
  // Turned round at the very beginning, there is nothing before: it runs back over itself.
  const turned = index === 0 && old.speed * wanted < 0;
  const from = turned ? speeds.from + old.length * old.speed : speeds.from;
  return putSpeeds(doc, comp, layer, { from, list });
}

/** How long a standstill lasts. */
export function setStillLength(
  doc: RuneDocument,
  comp: Composition,
  layer: RampLayer,
  index: number,
  length: number,
): RampResult {
  const speeds = speedsOf(layer);
  const old = speeds.list[index];
  if (!old || !isStill(old)) return { ops: [] };
  const long = Math.max(1 / comp.fps, snapToFrame(length, comp.fps));
  return putSpeeds(doc, comp, layer, {
    from: speeds.from,
    list: speeds.list.with(index, { length: long, speed: 0 }),
  });
}

/** Takes a stretch out: a standstill goes, anything else takes the speed of its neighbour. */
export function removeStretch(
  doc: RuneDocument,
  comp: Composition,
  layer: RampLayer,
  index: number,
): RampResult {
  const speeds = speedsOf(layer);
  const old = speeds.list[index];
  if (!old || speeds.list.length < 2) return { ops: [] };
  const origin = speeds.list.map((_, i): number | null => i);
  if (isStill(old)) {
    const list = speeds.list.toSpliced(index, 1);
    origin.splice(index, 1);
    // Two halves that a standstill had parted are one again.
    const [a, b] = [list[index - 1], list[index]];
    if (a && b && Math.abs(a.speed - b.speed) < 1e-3) {
      const was = {
        from: speeds.from,
        list: [
          ...speeds.list.slice(0, index - 1),
          { ...a, length: a.length + b.length },
          ...list.slice(index + 1),
        ],
      };
      return putSpeeds(doc, comp, layer, was, joined(speeds, index, true));
    }
    return putSpeeds(doc, comp, layer, { from: speeds.from, list }, { origin });
  }
  const beside = [speeds.list[index - 1], speeds.list[index + 1]].find((s) => s && !isStill(s));
  const speed = beside && beside.speed * old.speed > 0 ? beside.speed : Math.sign(old.speed);
  const length = Math.abs(old.length * old.speed) / Math.abs(speed);
  const list = speeds.list.with(index, { length, speed });
  const at = speeds.list[index - 1] === beside && beside ? index - 1 : index;
  if (!beside || beside.speed !== speed) return putSpeeds(doc, comp, layer, { ...speeds, list });
  const [a, b] = [list[at] as Stretch, list[at + 1] as Stretch];
  const merged = list.toSpliced(at, 2, { length: a.length + b.length, speed });
  return putSpeeds(doc, comp, layer, { from: speeds.from, list: merged }, joined(speeds, at));
}

/**
 * How moments move when stretch `at` and the next become one: subtitles need no more than the
 * stretches as they were, with the two seen as one. `parted`: a standstill lay between them.
 */
function joined(speeds: Speeds, at: number, parted = false): { origin: number[]; was: Speeds } {
  const first = parted ? at - 1 : at;
  const count = parted ? 3 : 2;
  const both = speeds.list.slice(first, first + count);
  const length = both.reduce((sum, s) => sum + s.length, 0);
  const way = both.reduce((sum, s) => sum + s.length * s.speed, 0);
  const list = speeds.list.toSpliced(first, count, { length, speed: way / length });
  return { was: { from: speeds.from, list }, origin: list.map((_, i) => i) };
}

/** The whole clip the other way round. */
export function reverse(doc: RuneDocument, comp: Composition, layer: RampLayer): RampResult {
  const speeds = speedsOf(layer);
  const count = speeds.list.length;
  const list = speeds.list.map((s) => ({ ...s, speed: -s.speed || 0 })).reverse();
  const origin = list.map((_, i) => count - 1 - i);
  return putSpeeds(doc, comp, layer, { from: places(speeds).at(-1) as number, list }, { origin });
}

/** Changes of speed take their time, or happen at once. */
export const setSmooth = (
  doc: RuneDocument,
  comp: Composition,
  layer: RampLayer,
  smooth: boolean,
): RampResult => putSpeeds(doc, comp, layer, speedsOf(layer), { smooth });

/** One even speed again, over all the source the clip shows. */
export function resetSpeed(doc: RuneDocument, comp: Composition, layer: RampLayer): RampResult {
  const speeds = speedsOf(layer);
  const at = places(speeds);
  const [low, high] = [Math.min(...at), Math.max(...at)];
  if (high - low < 1 / comp.fps) {
    const list = [{ length: layer.end - layer.start, speed: 1 }];
    return putSpeeds(doc, comp, layer, { from: low, list }, { smooth: false, origin: [null] });
  }
  return putSpeeds(
    doc,
    comp,
    layer,
    { from: low, list: [{ length: high - low, speed: 1 }] },
    {
      smooth: false,
      origin: [0],
      was: { from: speeds.from, list: [{ length: lengthOf(speeds), speed: 1 }] },
    },
  );
}
