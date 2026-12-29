import {
  type Composition,
  copyLayers,
  type IdFactory,
  type Layer,
  type LayerOf,
  type Operation,
  type RuneDocument,
} from "@rune/document";
import { SAME_TIME, snapToFrame, sourceTime } from "@rune/motion";

/**
 * Several cameras on one event. Nothing new is in the project: each camera stays a clip (its
 * source, out of sight), and the cut is ordinary clips above them that carry the camera's number.
 * One source, at no opacity, gives the sound of the whole.
 */

export type Camera = LayerOf<"video">;

export interface MulticamResult {
  ops: Operation[];
  problem?: string;
}

const isCamera = (l: Layer): l is Camera => l.type === "video" && l.props.angle !== undefined;
/** A source whose sound is on, or was before it was muted: it lies there without a picture. */
const isUnseen = ({ transform: { opacity } }: Camera) => opacity.v === 0 && !opacity.keys?.length;
const isSource = (l: Camera) => l.hidden || !l.props.muted || isUnseen(l);
const layersOf = (comp: Composition) =>
  comp.layerOrder.flatMap((id): Layer[] => (comp.layers[id] ? [comp.layers[id] as Layer] : []));

/** The source of each camera: the lowest, as a clip of the cut may have been hidden or unmuted. */
export const cameras = (comp: Composition): Camera[] =>
  layersOf(comp)
    .filter(isCamera)
    .filter(isSource)
    .filter((l, i, all) => all.findIndex((o) => o.props.angle === l.props.angle) === i)
    .sort((a, b) => (a.props.angle as number) - (b.props.angle as number));

export function cuts(comp: Composition): Camera[] {
  const sources = cameras(comp);
  return layersOf(comp)
    .filter(isCamera)
    .filter((l) => !l.hidden && !sources.includes(l))
    .sort((a, b) => a.start - b.start);
}

export const cutAt = (comp: Composition, t: number) =>
  cuts(comp).find((c) => c.start <= t + SAME_TIME && t < c.end - SAME_TIME);

/** The moment of the composition at which a camera's file begins. */
export const zeroOf = (l: Camera) =>
  l.props.time ? l.start - sourceTime(l, l.start) : l.start - l.props.offset / l.props.speed;

const clean = (t: number) => Math.round(t * 1e6) / 1e6;
const up = (t: number, fps: number) => Math.ceil(t * fps - 1e-4) / fps + 0;
const down = (t: number, fps: number) => Math.floor(t * fps + 1e-4) / fps;

const durationOf = (doc: RuneDocument, l: Camera) => {
  const asset = doc.assets[l.props.assetId];
  return asset?.kind === "video" ? asset.storage.duration : 0;
};

/** Which clip is listened to first: the longest with sound shares the most with the others. */
export function longestHeard(doc: RuneDocument, clips: readonly Camera[]): number {
  const lengths = clips.map((l) => {
    const asset = doc.assets[l.props.assetId];
    return asset?.kind === "video" && asset.storage.hasAudio ? asset.storage.duration : 0;
  });
  return lengths.indexOf(Math.max(...lengths));
}

/**
 * Seconds after the first clip's file that each file begins, from where their sound was found.
 * Where the sound says nothing (null), a camera stays as it lies, to be moved by hand.
 */
export function placeBySound(clips: readonly Camera[], found: readonly (number | null)[]) {
  const lies = clips.map((clip) => zeroOf(clip) - zeroOf(clips[0] as Camera));
  const heard = found.findIndex((at) => at !== null);
  const start = (lies[heard] ?? 0) - (found[heard] ?? 0);
  return lies.map((lie, i) => {
    const at = found[i] ?? null;
    return at === null ? lie : start + at;
  });
}

/** A clip of the cut: the camera's picture for a stretch of time, silent. */
function cutOf(camera: Camera, start: number, end: number, name: string, ids?: IdFactory): Camera {
  const [copy] = copyLayers([camera], ids) as [Camera];
  copy.name = name;
  delete copy.hidden;
  delete copy.parentId;
  copy.start = clean(start);
  copy.end = clean(end);
  copy.transform.opacity = { v: 1 };
  copy.props.muted = true;
  copy.props.fadeIn = 0;
  copy.props.fadeOut = 0;
  // A camera that runs along a curve has it in composition time: its cuts take it as it is.
  if (!camera.props.time) copy.props.offset = clean(Math.max(0, start - zeroOf(camera)));
  return copy;
}

const nameOf = (camera: Camera) => `Cut ${camera.props.angle}`;

/**
 * `at` says for each camera how many seconds after the first one's file its own file begins. The
 * first clip keeps its place unless another camera started earlier than the composition does.
 */
export function makeMulticam(
  doc: RuneDocument,
  comp: Composition,
  ids: readonly string[],
  at: readonly number[],
  makeId?: IdFactory,
): MulticamResult {
  const picked = ids.map((id) => comp.layers[id]);
  if (picked.length < 2 || picked.length > 16) return { ops: [], problem: "Pick 2 to 16 cameras" };
  if (picked.some((l) => l?.type !== "video" || l.locked)) {
    return { ops: [], problem: "Pick unlocked footage clips only" };
  }
  const clips = picked as Camera[];
  if (clips.some((l) => l.props.speed !== 1 || l.props.loop || l.props.time)) {
    return { ops: [], problem: "Set every camera to 100% speed, without loop" };
  }
  const first = zeroOf(clips[0] as Camera);
  let zeros = clips.map((_, i) => first + (at[i] ?? 0));
  const early = Math.min(0, ...zeros);
  zeros = zeros.map((z) => z - early);
  const lengths = clips.map((l) => durationOf(doc, l));
  const loudest = longestHeard(doc, clips);
  const sources = clips.map((clip, i): Camera => {
    const zero = zeros[i] as number;
    const start = up(zero, comp.fps);
    const source = structuredClone(clip);
    source.start = clean(start);
    source.end = clean(Math.max(start + 1 / comp.fps, down(zero + (lengths[i] ?? 0), comp.fps)));
    source.props.offset = clean(Math.max(0, start - zero));
    source.props.angle = i + 1;
    delete source.props.muted;
    delete source.transitionIn;
    delete source.transitionOut;
    if (i === loudest) {
      delete source.hidden;
      source.transform.opacity = { v: 0 };
    } else source.hidden = true;
    return source;
  });
  const marks = [...new Set(sources.flatMap((s) => [s.start, s.end]))].sort((a, b) => a - b);
  const spans: { camera: number; start: number; end: number }[] = [];
  for (let i = 0; i + 1 < marks.length; i++) {
    const [start, end] = [marks[i] as number, marks[i + 1] as number];
    const camera = sources.findIndex(
      (s) => s.start <= start + SAME_TIME && s.end >= end - SAME_TIME,
    );
    const last = spans.at(-1);
    if (camera < 0) continue;
    // Stay with a camera while it has a picture: cutting is for the person to do.
    if (last && Math.abs(last.end - start) < SAME_TIME) {
      const held = sources[last.camera] as Camera;
      if (held.end >= end - SAME_TIME) {
        last.end = end;
        continue;
      }
    }
    spans.push({ camera, start, end });
  }
  const program = spans.map((span) => {
    const clip = clips[span.camera] as Camera;
    const made = cutOf(
      sources[span.camera] as Camera,
      span.start,
      span.end,
      nameOf(sources[span.camera] as Camera),
      makeId,
    );
    made.transform.opacity = structuredClone(clip.transform.opacity);
    return made;
  });
  const needed = Math.max(comp.duration, ...sources.map((s) => s.end));
  return {
    ops: [
      ...(needed > comp.duration
        ? [
            {
              type: "composition.update",
              params: { compositionId: comp.id, set: { duration: needed } },
            } as Operation,
          ]
        : []),
      { type: "layer.remove", params: { compositionId: comp.id, layerIds: [...ids] } },
      { type: "layer.add", params: { compositionId: comp.id, layers: sources, index: 0 } },
      { type: "layer.add", params: { compositionId: comp.id, layers: program } },
    ] as Operation[],
  };
}

const set = (comp: Composition, id: string, path: string, value: unknown): Operation =>
  ({
    type: "layer.set",
    params: {
      compositionId: comp.id,
      layerId: id,
      path,
      ...(value !== undefined && { value }),
    },
  }) as Operation;

const remove = (comp: Composition, layerIds: string[]): Operation =>
  ({ type: "layer.remove", params: { compositionId: comp.id, layerIds } }) as Operation;

/** Changes one clip of the cut in place of its ends, in an order that is valid at each step. */
function retime(comp: Composition, clip: Camera, start: number, end: number, offset: number) {
  const ends = [
    set(comp, clip.id, "start", clean(start)),
    set(comp, clip.id, "end", clean(end)),
  ] as const;
  const order = start >= clip.end ? [ends[1], ends[0]] : [...ends];
  return [...order, set(comp, clip.id, "props.offset", clean(Math.max(0, offset)))];
}

/**
 * Shows camera `angle` from `t` to the next cut; with `whole`, for the whole clip under `t`.
 * Clips of the same camera that meet become one.
 */
export function cutTo(
  comp: Composition,
  t: number,
  angle: number,
  whole = false,
  makeId?: IdFactory,
): MulticamResult {
  const camera = cameras(comp).find((c) => c.props.angle === angle);
  if (!camera) return { ops: [] };
  const time = snapToFrame(t, comp.fps);
  const old = cutAt(comp, time);
  if (old?.props.angle === angle) return { ops: [] };
  const program = cuts(comp);
  const next = program.find((c) => c.start > time + SAME_TIME);
  let from = old && (whole || time - old.start < 0.5 / comp.fps) ? old.start : time;
  if (whole && from < camera.start) from = camera.start;
  const limit = old ? old.end : (next?.start ?? camera.end);
  let end = Math.min(limit, camera.end);
  if (from < camera.start - SAME_TIME || end - from < 0.5 / comp.fps) {
    return { ops: [], problem: `Camera ${angle} has no picture here` };
  }
  const ops: Operation[] = [];
  const same = (a: Camera, at: number) =>
    a.props.angle === angle &&
    [at, a.end - SAME_TIME].every(
      (t) => Math.abs(sourceTime(a, t) - sourceTime(camera, t)) < 0.5 / comp.fps,
    );
  const before = program.find(
    (c) => c !== old && Math.abs(c.end - from) < SAME_TIME && same(c, c.start),
  );
  const after = program.find(
    (c) => c !== old && Math.abs(c.start - end) < SAME_TIME && same(c, c.start),
  );
  if (after && !(old && end < old.end - SAME_TIME)) {
    end = after.end;
    ops.push(remove(comp, [after.id]));
  }
  if (old) {
    const rest = old.end > limit - SAME_TIME && end < old.end - SAME_TIME;
    if (rest && !after) {
      const [tail] = copyLayers([old], makeId) as [Camera];
      tail.start = clean(end);
      if (!old.props.time) tail.props.offset = clean(old.props.offset + (end - old.start));
      ops.push({
        type: "layer.add",
        params: { compositionId: comp.id, layers: [tail] },
      } as Operation);
    }
    if (from > old.start + SAME_TIME) ops.push(set(comp, old.id, "end", clean(from)));
    else ops.push(remove(comp, [old.id]));
  }
  if (before) ops.push(set(comp, before.id, "end", clean(end)));
  else {
    ops.push({
      type: "layer.add",
      params: {
        compositionId: comp.id,
        layers: [cutOf(camera, from, end, nameOf(camera), makeId)],
      },
    } as Operation);
  }
  return { ops };
}

/** By hand: camera `angle`'s file begins `seconds` later; its clips keep their place and follow. */
export function shiftCamera(
  doc: RuneDocument,
  comp: Composition,
  angle: number,
  seconds: number,
): MulticamResult {
  const camera = cameras(comp).find((c) => c.props.angle === angle);
  if (!camera || !seconds) return { ops: [] };
  if (camera.props.time) {
    // Its curve has composition time: only the moments it shows change.
    const clips = [camera, ...cuts(comp).filter((c) => c.props.angle === angle && c.props.time)];
    return {
      ops: clips.map((c) => {
        const later = (v: number) => clean(Math.max(0, v - seconds));
        const { v, keys, ...rest } = c.props.time as NonNullable<Camera["props"]["time"]>;
        const time = {
          ...rest,
          v: later(v),
          ...(keys && { keys: keys.map((k) => ({ ...k, v: later(k.v) })) }),
        };
        return set(comp, c.id, "props.time", time);
      }),
    };
  }
  const length = durationOf(doc, camera);
  const zero = zeroOf(camera) + seconds;
  const start = up(Math.max(0, zero), comp.fps);
  const end = down(zero + length, comp.fps);
  if (end - start < 1 / comp.fps) return { ops: [], problem: "That moves the camera off the film" };
  const ops = retime(comp, camera, start, end, start - zero);
  for (const clip of cuts(comp).filter((c) => c.props.angle === angle)) {
    const from = Math.max(clip.start, start);
    const to = Math.min(clip.end, end);
    if (to - from < 0.5 / comp.fps) ops.push(remove(comp, [clip.id]));
    else ops.push(...retime(comp, clip, from, to, from - zero));
  }
  return { ops };
}

/**
 * A cut got other speeds: `made` is how it is now and `by` how far what follows it moved. All cameras
 * take the same way there, so that sound and later cuts stay together.
 */
export function camerasFollow(
  comp: Composition,
  old: Layer,
  made: Camera,
  by: number,
): Operation[] {
  if (old.type !== "video" || !cuts(comp).some((c) => c.id === old.id)) return [];
  const own = cameras(comp).find((c) => c.props.angle === old.props.angle);
  if (!own) return [];
  return cameras(comp).flatMap((camera) => {
    if (camera.locked || camera.start >= old.end - SAME_TIME || camera.end <= old.start) return [];
    const between = sourceTime(camera, old.start) - sourceTime(own, old.start);
    const at = (t: number, v: number) => ({ t: clean(t), v: clean(v) });
    const had = camera.props.time?.keys ?? [
      at(camera.start, sourceTime(camera, camera.start)),
      at(camera.end, sourceTime(camera, camera.end)),
    ];
    const inside = (made.props.time?.keys ?? [])
      .filter((k) => k.t > made.start + SAME_TIME && k.t < made.end - SAME_TIME)
      .map((k) => ({ ...k, ...at(k.t, k.v + between) }));
    const edge = (t: number) => made.props.time?.keys?.find((k) => Math.abs(k.t - t) < SAME_TIME);
    const [first, last] = [edge(made.start), edge(made.end)];
    const keys = fromZero([
      ...had.filter((k) => k.t < old.start - SAME_TIME),
      {
        ...at(made.start, sourceTime(made, made.start) + between),
        ...(first?.out && { out: first.out }),
      },
      ...inside,
      { ...at(made.end, sourceTime(made, made.end) + between), ...(last?.in && { in: last.in }) },
      // Then on from where the next cut begins.
      at(made.end + 2 * SAME_TIME, sourceTime(camera, old.end + 2 * SAME_TIME)),
      ...had.filter((k) => k.t > old.end + SAME_TIME).map((k) => ({ ...k, t: clean(k.t + by) })),
    ]);
    return [
      ...(by === 0 ? [] : [set(comp, camera.id, "end", clean(camera.end + by))]),
      set(comp, camera.id, "props.time", { v: (keys[0] as { v: number }).v, keys }),
    ];
  });
}

/** A camera that was switched on later has no picture yet at first: its curve begins where it does. */
function fromZero<K extends { t: number; v: number }>(keys: K[]): K[] {
  return keys.map((key, i) => {
    if (key.v >= 0) return key;
    const other = [keys[i + 1], keys[i - 1]].find((k) => k && k.v > 0);
    const t = other ? key.t + ((other.t - key.t) * -key.v) / (other.v - key.v) : key.t;
    return { ...key, t: clean(t), v: 0 };
  });
}

export const isHeard = (camera: Camera) => !camera.hidden && !camera.props.muted;

/** Which camera's sound is heard. */
export function soundFrom(comp: Composition, angle: number): MulticamResult {
  const all = cameras(comp);
  if (!all.some((c) => c.props.angle === angle)) return { ops: [] };
  return {
    ops: all.flatMap((c) => {
      const heard = c.props.angle === angle;
      if (heard === isHeard(c)) return [];
      return [
        ...(c.props.muted ? [set(comp, c.id, "props.muted", undefined)] : []),
        set(comp, c.id, "hidden", heard ? undefined : true),
        set(comp, c.id, "transform.opacity", { v: heard ? 0 : 1 }),
      ];
    }),
  };
}
