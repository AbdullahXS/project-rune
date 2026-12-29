/** Music in a project: how it was made is kept with the file, so that it can be made again. */
import {
  type AudioAsset,
  type Composition,
  createLayer,
  type Layer,
  type Operation,
  type RuneDocument,
} from "@rune/document";
import { type MusicRequest, musicPlace, musicRequest, placeRequest } from "@rune/generate";
import { snapToFrame } from "@rune/motion";
import type { SoundRequest } from "./music.worker.ts";

const LIBRARY = "rune-music";
const PLACES = "rune-places";
type Origin = NonNullable<AudioAsset["from"]>;

/** `version` holds seed, seconds, pace and fullness. */
export function originOf(request: SoundRequest): Origin {
  if ("place" in request) {
    const { place, seed, seconds } = request.place;
    return { library: PLACES, id: place, version: [seed, seconds].join(" ") };
  }
  const { character, seed, seconds, pace, fullness } = request.music;
  return {
    library: LIBRARY,
    id: character,
    version: [seed, seconds, pace ?? 0, fullness ?? 1].join(" "),
  };
}
/** Null for a sound that was not made here. */
export function requestOf(asset: { from?: Origin | undefined } | undefined): SoundRequest | null {
  const from = asset?.from;
  if (!from || (from.library !== LIBRARY && from.library !== PLACES)) return null;
  const [seed, seconds, pace, fullness] = (from.version ?? "").split(" ").map(Number);
  const raw = { seed, seconds, pace, fullness } as Partial<MusicRequest>;
  if (from.library === LIBRARY) return { music: musicRequest({ ...raw, character: from.id }) };
  if (!musicPlace(from.id)) return null;
  return { place: placeRequest({ ...raw, place: from.id, loop: true } as never) };
}

export interface MusicLayer {
  layer: Extract<Layer, { type: "audio" }>;
  asset: AudioAsset;
  music: MusicRequest;
}
/** The music made here that a film already has. */
export function musicIn(doc: RuneDocument, comp: Composition): MusicLayer | null {
  for (const id of comp.layerOrder) {
    const layer = comp.layers[id];
    if (layer?.type !== "audio") continue;
    const asset = doc.assets[layer.props.assetId];
    const made = asset?.kind === "audio" ? requestOf(asset) : null;
    if (made && "music" in made) return { layer, asset: asset as AudioAsset, music: made.music };
  }
  return null;
}

/** Whether the music ends with the film, to a tenth of a second. */
export const fits = (seconds: number, comp: Composition) => Math.abs(seconds - comp.duration) < 0.1;

/**
 * Lays it under the whole film. Two pieces at once are never meant, so music takes the place of
 * the music that is there; the sound of a place is added and goes round.
 */
export function putInFilm(
  doc: RuneDocument,
  comp: Composition,
  asset: AudioAsset,
): { ops: Operation[]; layerId: string; replaced: boolean } {
  const made = requestOf(asset);
  const before = made && "music" in made ? musicIn(doc, comp) : null;
  const end = snapToFrame(comp.duration, comp.fps);
  const at = { compositionId: comp.id };
  const add: Operation = { type: "asset.add", params: { asset } };
  if (before) {
    const { layer } = before;
    // A speed curve belonged to the old piece.
    const { time: _, ...props } = layer.props;
    const set = (path: string, value: unknown) =>
      ({ type: "layer.set", params: { ...at, layerId: layer.id, path, value } }) as Operation;
    return {
      layerId: layer.id,
      replaced: true,
      ops: [
        add,
        set("props", { ...props, assetId: asset.id, offset: 0, speed: 1 }),
        // The beginning first: a layer may not end before it starts.
        set("start", 0),
        set("end", end),
        set("name", asset.name.slice(0, 120)),
      ],
    };
  }
  const place = Boolean(made && "place" in made);
  const layer = createLayer(comp, "audio", {
    start: 0,
    end,
    name: asset.name.slice(0, 120),
    props: { assetId: asset.id, ...(place && { loop: true }) } as never,
  }) as Layer;
  return {
    layerId: layer.id,
    replaced: false,
    ops: [add, { type: "layer.add", params: { ...at, layers: [layer], index: 0 } }],
  };
}
