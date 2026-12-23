import { EFFECTS, type EffectParam, type Keyframe } from "@rune/document";
import { snapToFrame } from "@rune/motion";
import { fontSize, idsOf, pixelScale, placeSpan, type Span, type Target } from "./context.ts";
import type { OwnPreset } from "./format.ts";
import { PIXEL_PARAMS } from "./pixel-params.ts";
import type { Plan } from "./types.ts";

/** One of a person's own presets made concrete for a layer. */

const round = (v: number) => Math.round(v * 10000) / 10000;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * Saved times moved to the layer and stretched to the room there is. Keys that would share a
 * frame are dropped, the two ends last.
 */
export function retime<T>(list: Keyframe<T>[], duration: number, span: Span): Keyframe<T>[] {
  const frames = duration > 0 ? span.frames / duration : 0;
  const chosen = new Map<number, Keyframe<T>>();
  list.forEach((key, i) => {
    const frame = duration > 0 ? Math.round(Math.min(1, key.t / duration) * span.frames) : 0;
    const last = i === list.length - 1;
    if (!chosen.has(frame) || last || (frames > 0 && frame > 0)) chosen.set(frame, key);
  });
  return [...chosen]
    .sort((a, b) => a[0] - b[0])
    .map(([frame, key]) => ({ ...key, t: snapToFrame(span.start + frame / span.fps, span.fps) }));
}

type Anim = { v: unknown; keys?: Keyframe<unknown>[] | undefined };

const isAnim = (value: unknown): value is Anim =>
  typeof value === "object" && value !== null && !Array.isArray(value) && "v" in value;

/** Every animated value inside `node`, retimed and passed through `fit`. */
export function eachAnim(node: unknown, change: (anim: Anim, key: string) => Anim): unknown {
  if (Array.isArray(node)) return node.map((n) => eachAnim(n, change));
  if (typeof node !== "object" || node === null) return node;
  return Object.fromEntries(
    Object.entries(node).map(([key, value]) => [
      key,
      isAnim(value) ? change(value, key) : eachAnim(value, change),
    ]),
  );
}

export const mapAnim = (anim: Anim, value: (v: never) => unknown, keys = anim.keys): Anim => ({
  v: value(anim.v as never),
  ...(keys && { keys: keys.map((k) => ({ ...k, v: value(k.v as never) })) }),
});

export const scalePair =
  (k: number) =>
  ([x, y]: [number, number]) => [round(x * k), round(y * k)];

export function compileOwn(preset: OwnPreset, t: Target): Plan {
  const span = placeSpan(t, preset.kind, preset.duration);
  const k = pixelScale(t.frame ?? t.comp);
  const ids = idsOf(t);
  const em = fontSize(t.layer, t.time) || 100;
  const timed = (anim: Anim) =>
    anim.keys ? { ...anim, keys: retime(anim.keys, preset.duration, span) } : anim;

  const tracks = (preset.tracks ?? []).map((track) => {
    const keys = retime(track.keys as Keyframe<number | [number, number]>[], preset.duration, span);
    return {
      on: track.on,
      keys:
        track.on === "position"
          ? keys.map((key) => ({
              ...key,
              v: scalePair(k)(key.v as [number, number]) as [number, number],
            }))
          : keys,
    };
  });

  const animators = (preset.animators ?? []).map((saved) => {
    const moved = eachAnim(saved, (anim, key) => {
      const next = timed(anim);
      if (key === "position") return mapAnim(next, scalePair(em));
      if (key === "blur") return mapAnim(next, (v: number) => clamp(round(v * em), 0, 500));
      return next;
    }) as typeof saved;
    return { ...moved, id: ids("x") };
  });

  const effects = (preset.effects ?? []).map((saved) => {
    const specs = EFFECTS[saved.type].params as Record<string, EffectParam>;
    const params = eachAnim(saved.params, (anim, key) => {
      const spec = specs[key];
      const next = timed(anim);
      if (spec?.kind === "number" && PIXEL_PARAMS.has(`${saved.type}.${key}`)) {
        return mapAnim(next, (v: number) => clamp(round(v * k), spec.min, spec.max));
      }
      return next;
    });
    return { ...saved, params, id: ids("e") } as Record<string, unknown>;
  });

  const shape = Object.fromEntries(
    Object.entries(preset.shape ?? {}).map(([name, value]) => [name, eachAnim(value, timed)]),
  );
  return { tracks, animators, effects, shape, outline: Boolean(preset.shape) };
}
