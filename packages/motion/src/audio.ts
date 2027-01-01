import type { Composition, Layer, LayerOf, RuneDocument, SoundFx } from "@rune/document";
import { bindExpressions, numberAt } from "./expression/values.ts";
import { sourceTime, spansInside } from "./playback.ts";
import { type TransitionSpan, transitionSpans } from "./transition.ts";

/** What is heard and when. Pure data, so preview and export mix exactly the same. */
export interface AudioClip {
  /** Unique within the schedule, also when a composition is nested twice. */
  id: string;
  assetId: string;
  /** Composition seconds, `end` not included. */
  start: number;
  end: number;
  /** Seconds inside the file at `start`. */
  offset: number;
  /** File seconds per composition second. */
  speed: number;
  loop: boolean;
  /**
   * The second of the file at a composition time, for a clip whose speed changes. It then counts
   * instead of `offset` and `speed`; below 0 and past the end there is silence, unless it loops.
   */
  place?: (t: number) => number;
  /** The pitch stays as recorded whatever the speed. */
  keepPitch?: boolean;
  /** Another clip goes on exactly where this one begins or ends: a cut nobody should hear. */
  joined?: { start: boolean; end: boolean };
  /** Done to the sound before its volume. */
  sound?: SoundFx;
  /** Volume at a composition time: keys, fades and nesting included. */
  gain(t: number): number;
  /** Where it is heard at a composition time, -1 left to 1 right. Left out: as recorded. */
  pan?: (t: number) => number;
}

type MediaLayer = LayerOf<"video"> | LayerOf<"audio">;

/** Place inside the file at composition time `t`, or null when the file has ended. */
export function mediaTime(layer: MediaLayer, duration: number, t: number): number | null {
  const time = sourceTime(layer, t);
  if (time < 0) return null;
  if (layer.props.loop) return time % duration;
  return time < duration - 1e-6 ? time : null;
}

/** How a clip crosses into its neighbours; a fade of its own does not apply on such a side. */
interface Crossing {
  arrive?: TransitionSpan;
  leave?: TransitionSpan;
}

/** One file playing on over the cut: its two halves are the same sound and simply add up. */
function carriesOn(span: TransitionSpan): boolean {
  const { from: a, to: b } = span;
  if (!a || !b || (a.type !== "video" && a.type !== "audio") || a.type !== b.type) return false;
  const [p, q] = [a.props, b.props as typeof a.props];
  const [from, to] = [sourceTime(a, b.start), sourceTime(b as typeof a, b.start)];
  if (p.assetId !== q.assetId || Math.abs(from - to) >= 1e-4) return false;
  if (!p.time && !q.time) return p.speed === q.speed;
  // Along curves the two have to run alike for as long as both are heard.
  return [span.start, span.end].every(
    (t) => Math.abs(sourceTime(a, t) - sourceTime(b as typeof a, t)) < 1e-4,
  );
}

const cross = (span: TransitionSpan, t: number, rising: boolean) => {
  const x = Math.min(1, Math.max(0, (t - span.start) / (span.end - span.start)));
  const k = rising ? x : 1 - x;
  return carriesOn(span) ? k : Math.sin((k * Math.PI) / 2);
};

const fade = (layer: MediaLayer, t: number, { arrive, leave }: Crossing = {}) => {
  const fadeIn = arrive ? 0 : layer.props.fadeIn;
  const fadeOut = leave ? 0 : layer.props.fadeOut;
  const crossed = (arrive ? cross(arrive, t, true) : 1) * (leave ? cross(leave, t, false) : 1);
  const rise = fadeIn > 0 ? Math.min(1, (t - layer.start) / fadeIn) : 1;
  const fall = fadeOut > 0 ? Math.min(1, (layer.end - t) / fadeOut) : 1;
  // Equal-power curve: two clips that cross-fade keep the same loudness.
  return crossed * Math.sin((Math.max(0, Math.min(rise, fall)) * Math.PI) / 2);
};

const placeAt = (c: AudioClip, t: number) =>
  c.place ? c.place(t) : c.offset + (t - c.start) * c.speed;
const speedAt = (c: AudioClip, t: number) =>
  c.place ? (c.place(t + 5e-4) - c.place(t - 5e-4)) / 1e-3 : c.speed;

/** Marks clips that carry on one another: same file, same speed, same place, same volume. */
function join(clips: AudioClip[]): AudioClip[] {
  const key = (c: AudioClip, t: number) => `${c.assetId} ${Math.round(t * 1e5)}`;
  const starts = new Map<string, AudioClip[]>();
  for (const c of clips) {
    if (c.loop) continue;
    const at = key(c, c.start);
    starts.set(at, [...(starts.get(at) ?? []), c]);
  }
  const before = new Set<AudioClip>();
  const after = new Set<AudioClip>();
  for (const a of clips) {
    if (a.loop) continue;
    const place = placeAt(a, a.end);
    const speed = speedAt(a, a.end);
    const next = (starts.get(key(a, a.end)) ?? []).find(
      (b) =>
        !before.has(b) &&
        JSON.stringify(a.sound) === JSON.stringify(b.sound) &&
        Boolean(a.keepPitch) === Boolean(b.keepPitch) &&
        Math.abs(speedAt(b, b.start) - speed) <= (a.place || b.place ? 0.02 : 0) &&
        Math.abs(placeAt(b, b.start) - place) < 1e-5 * Math.abs(speed) + 1e-6 &&
        Math.abs(a.gain(a.end) - b.gain(b.start)) < 0.01 &&
        Math.abs((a.pan?.(a.end) ?? 0) - (b.pan?.(b.start) ?? 0)) < 0.01,
    );
    if (!next) continue;
    after.add(a);
    before.add(next);
  }
  return clips.map((c) => {
    if (!before.has(c) && !after.has(c)) return c;
    return { ...c, joined: { start: before.has(c), end: after.has(c) } };
  });
}

/** Every sound of a composition, those inside nested compositions included. */
export function audioClips(doc: RuneDocument, comp: Composition): AudioClip[] {
  bindExpressions(doc);
  return join(collect(doc, comp, 0));
}

function collect(doc: RuneDocument, comp: Composition, depth: number): AudioClip[] {
  const layers = Object.values(comp.layers);
  const mattes = new Set(layers.flatMap((l) => (l.matte ? [l.matte.layerId] : [])));
  const solo = layers.some((l) => l.solo);
  const out: AudioClip[] = [];
  const silent = (l: Layer) => l.hidden || mattes.has(l.id) || (solo && !l.solo);
  const crossings = new Map<string, Crossing>();
  for (const span of transitionSpans(comp)) {
    // Out of nothing or into nothing only the picture changes; sound has its own fades.
    if (!span.from || !span.to || silent(span.from) || silent(span.to)) continue;
    crossings.set(span.from.id, { ...crossings.get(span.from.id), leave: span });
    crossings.set(span.to.id, { ...crossings.get(span.to.id), arrive: span });
  }
  for (const id of comp.layerOrder) {
    const layer = comp.layers[id] as Layer;
    if (silent(layer)) continue;
    const crossing = crossings.get(id) ?? {};
    let from = Math.max(0, crossing.arrive?.start ?? layer.start);
    const to = Math.min(comp.duration, crossing.leave?.end ?? layer.end);
    if (to <= from) continue;
    if (layer.type === "video" || layer.type === "audio") {
      const { props } = layer;
      const { pan } = props;
      const asset = doc.assets[props.assetId];
      if (asset?.kind !== layer.type || props.muted) continue;
      if (asset.kind === "video" && !asset.storage.hasAudio) continue;
      const { duration } = asset.storage;
      const shared = {
        assetId: asset.id,
        ...(props.sound && { sound: props.sound }),
        ...(props.keepPitch && { keepPitch: true }),
        // A curve may swing past its keys; past the side there is nothing.
        ...(pan && { pan: (t: number) => Math.max(-1, Math.min(1, numberAt(pan, t))) }),
        gain: (t: number) => numberAt(props.volume, t) * fade(layer, t, crossing),
      };
      if (props.time) {
        const place = (t: number) => sourceTime(layer, t);
        const marks = (props.time.keys ?? []).map((k) => k.t);
        const spans = props.loop
          ? [[from, to] as [number, number]]
          : spansInside(place, from, to, 0, duration, marks);
        spans.forEach(([start, end], i) => {
          out.push({
            ...shared,
            id: i ? `${id}#${i}` : id,
            start,
            end,
            offset: place(start),
            speed: 1,
            loop: props.loop ?? false,
            place,
          });
        });
        continue;
      }
      // A crossing may begin before the file does.
      if (!props.loop) from = Math.max(from, layer.start - props.offset / props.speed);
      const offset = (from - layer.start) * props.speed + props.offset;
      const loop = props.loop ?? false;
      if (to <= from) continue;
      const end = loop ? to : Math.min(to, from + (duration - offset) / props.speed);
      if (end <= from) continue;
      out.push({
        ...shared,
        id,
        start: from,
        end,
        offset: loop ? ((offset % duration) + duration) % duration : offset,
        speed: props.speed,
        loop,
      });
    } else if (layer.type === "comp" && depth < 32) {
      const nested = doc.compositions?.[layer.props.compId];
      if (!nested) continue;
      const { speed, offset, time } = layer.props;
      if (time) {
        const inner = (t: number) => sourceTime(layer, t);
        const marks = (time.keys ?? []).map((k) => k.t);
        for (const clip of collect(doc, nested, depth + 1)) {
          const last = Math.min(clip.end, nested.duration);
          spansInside(inner, from, to, Math.max(0, clip.start), last, marks).forEach(
            ([start, end], i) => {
              const place = (t: number) => placeAt(clip, inner(t));
              const { pan } = clip;
              out.push({
                ...clip,
                id: `${id}/${clip.id}${i ? `#${i}` : ""}`,
                start,
                end,
                offset: place(start),
                speed: 1,
                place,
                gain: (t) => clip.gain(inner(t)),
                ...(pan && { pan: (t: number) => pan(inner(t)) }),
              });
            },
          );
        }
        continue;
      }
      // Nested time = (t - layer.start) * speed + offset.
      const outer = (inner: number) => (inner - offset) / speed + layer.start;
      const inner = (t: number) => (t - layer.start) * speed + offset;
      for (const clip of collect(doc, nested, depth + 1)) {
        const start = Math.max(from, outer(clip.start));
        const end = Math.min(to, outer(clip.end));
        if (end <= start) continue;
        const { pan } = clip;
        out.push({
          ...clip,
          id: `${id}/${clip.id}`,
          start,
          end,
          offset: clip.offset + (inner(start) - clip.start) * clip.speed,
          speed: clip.speed * speed,
          ...(clip.place && { place: (t: number) => placeAt(clip, inner(t)) }),
          gain: (t) => clip.gain(inner(t)),
          ...(pan && { pan: (t: number) => pan(inner(t)) }),
        });
      }
    }
  }
  return out;
}
