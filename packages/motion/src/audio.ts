import type { Composition, Layer, LayerOf, RuneDocument } from "@rune/document";
import { numberAt } from "./interpolate.ts";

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
  /** Another clip goes on exactly where this one begins or ends: a cut nobody should hear. */
  joined?: { start: boolean; end: boolean };
  /** Volume at a composition time: keys, fades and nesting included. */
  gain(t: number): number;
}

type MediaLayer = LayerOf<"video"> | LayerOf<"audio">;

/** Place inside the file at composition time `t`, or null when the file has ended. */
export function mediaTime(layer: MediaLayer, duration: number, t: number): number | null {
  const time = (t - layer.start) * layer.props.speed + layer.props.offset;
  if (time < 0) return null;
  if (layer.props.loop) return time % duration;
  return time < duration - 1e-6 ? time : null;
}

const fade = (layer: MediaLayer, t: number) => {
  const { fadeIn, fadeOut } = layer.props;
  const rise = fadeIn > 0 ? Math.min(1, (t - layer.start) / fadeIn) : 1;
  const fall = fadeOut > 0 ? Math.min(1, (layer.end - t) / fadeOut) : 1;
  // Equal-power curve: two clips that cross-fade keep the same loudness.
  return Math.sin((Math.max(0, Math.min(rise, fall)) * Math.PI) / 2);
};

/** Marks clips that carry on one another: same file, same speed, same place, same volume. */
function join(clips: AudioClip[]): AudioClip[] {
  const key = (c: AudioClip, t: number) => `${c.assetId} ${c.speed} ${Math.round(t * 1e5)}`;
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
    const place = a.offset + (a.end - a.start) * a.speed;
    const next = (starts.get(key(a, a.end)) ?? []).find(
      (b) =>
        !before.has(b) &&
        Math.abs(b.offset - place) < 1e-5 * a.speed + 1e-6 &&
        Math.abs(a.gain(a.end) - b.gain(b.start)) < 0.01,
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
export const audioClips = (doc: RuneDocument, comp: Composition): AudioClip[] =>
  join(collect(doc, comp, 0));

function collect(doc: RuneDocument, comp: Composition, depth: number): AudioClip[] {
  const layers = Object.values(comp.layers);
  const mattes = new Set(layers.flatMap((l) => (l.matte ? [l.matte.layerId] : [])));
  const solo = layers.some((l) => l.solo);
  const out: AudioClip[] = [];
  for (const id of comp.layerOrder) {
    const layer = comp.layers[id] as Layer;
    if (layer.hidden || mattes.has(id) || (solo && !layer.solo)) continue;
    const from = Math.max(0, layer.start);
    const to = Math.min(comp.duration, layer.end);
    if (to <= from) continue;
    if (layer.type === "video" || layer.type === "audio") {
      const { props } = layer;
      const asset = doc.assets[props.assetId];
      if (asset?.kind !== layer.type || props.muted) continue;
      if (asset.kind === "video" && !asset.storage.hasAudio) continue;
      const { duration } = asset.storage;
      const offset = (from - layer.start) * props.speed + props.offset;
      const loop = props.loop ?? false;
      const end = loop ? to : Math.min(to, from + (duration - offset) / props.speed);
      if (end <= from) continue;
      out.push({
        id,
        assetId: asset.id,
        start: from,
        end,
        offset: loop ? offset % duration : offset,
        speed: props.speed,
        loop,
        gain: (t) => numberAt(props.volume, t) * fade(layer, t),
      });
    } else if (layer.type === "comp" && depth < 32) {
      const nested = doc.compositions?.[layer.props.compId];
      if (!nested) continue;
      const { speed, offset } = layer.props;
      // Nested time = (t - layer.start) * speed + offset.
      const outer = (inner: number) => (inner - offset) / speed + layer.start;
      const inner = (t: number) => (t - layer.start) * speed + offset;
      for (const clip of collect(doc, nested, depth + 1)) {
        const start = Math.max(from, outer(clip.start));
        const end = Math.min(to, outer(clip.end));
        if (end <= start) continue;
        out.push({
          ...clip,
          id: `${id}/${clip.id}`,
          start,
          end,
          offset: clip.offset + (inner(start) - clip.start) * clip.speed,
          speed: clip.speed * speed,
          gain: (t) => clip.gain(inner(t)),
        });
      }
    }
  }
  return out;
}
