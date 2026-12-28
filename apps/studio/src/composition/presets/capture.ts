import type { Composition, Effect, Keyframe, Layer, Vec2 } from "@rune/document";
import { EFFECTS, type EffectParam } from "@rune/document";
import { layerProps, type Prop } from "../properties.ts";
import type { KeyRef } from "../view-store.ts";
import { fontSize, pixelScale } from "./context.ts";
import { type OwnPreset, OwnPresetSchema } from "./format.ts";
import { eachAnim, mapAnim, scalePair } from "./own.ts";
import { PIXEL_PARAMS } from "./pixel-params.ts";
import type { PresetKind } from "./types.ts";

/** Makes a preset out of a layer's animators, effects, shape operators or keys. */

export interface Capture {
  animators: boolean;
  effects: boolean;
  shape: boolean;
  keys: boolean;
}

const TRANSFORMS = ["position", "scale", "rotation", "opacity"] as const;
type Transform = (typeof TRANSFORMS)[number];

const round = (v: number) => Math.round(v * 10000) / 10000;

/** The transform keys a preset would take: the selected ones, or all of the layer's. */
function transformKeys(layer: Layer, selected: readonly KeyRef[]) {
  const mine = selected.filter((k) => k.layerId === layer.id);
  return TRANSFORMS.flatMap((on) => {
    const keys = (layer.transform[on].keys ?? []) as Keyframe<number | Vec2>[];
    const path = `transform.${on}`;
    const chosen = mine.length
      ? keys.filter((k) => mine.some((s) => s.path === path && Math.abs(s.t - k.t) < 1e-4))
      : keys;
    return chosen.length > 1 ? [{ on, keys: chosen }] : [];
  });
}

export function available(layer: Layer, selected: readonly KeyRef[]): Capture {
  return {
    animators: layer.type === "text" && Boolean(layer.props.animators?.length),
    effects: layer.effects.some((e) => e.type !== "look"),
    shape:
      layer.type === "shape" &&
      Boolean(layer.props.trim || layer.props.dash || layer.props.wiggle || layer.props.repeat),
    keys: transformKeys(layer, selected).length > 0,
  };
}

function relative(
  on: Transform,
  keys: Keyframe<number | Vec2>[],
  rest: number | Vec2,
  k: number,
): Keyframe<number | [number, number]>[] {
  const share = (v: number, base: number) => round(Math.abs(base) > 1e-6 ? v / base : v);
  return keys.map((key) => {
    const {
      pathIn: _,
      pathOut: __,
      ...kept
    } = key as Keyframe<number | Vec2> & {
      pathIn?: Vec2;
      pathOut?: Vec2;
    };
    let v: number | [number, number];
    if (on === "position") {
      const [x, y] = key.v as Vec2;
      const [a, b] = rest as Vec2;
      v = [round((x - a) / k), round((y - b) / k)];
    } else if (on === "scale") {
      const [x, y] = key.v as Vec2;
      const [a, b] = rest as Vec2;
      v = [share(x, a), share(y, b)];
    } else if (on === "rotation") v = round((key.v as number) - (rest as number));
    else v = Math.min(100, Math.max(0, share(key.v as number, rest as number)));
    return { ...kept, v };
  });
}

export function capturePreset(
  comp: Composition,
  layer: Layer,
  options: {
    name: string;
    kind: PresetKind;
    take: Capture;
    selected: readonly KeyRef[];
  },
): { ok: true; preset: OwnPreset } | { ok: false; message: string } {
  const { name, kind, take, selected } = options;
  const k = pixelScale(comp);
  const em = fontSize(layer, layer.start) || 100;
  const tracks = take.keys ? transformKeys(layer, selected) : [];
  const animators = take.animators && layer.type === "text" ? (layer.props.animators ?? []) : [];
  // A look is a file of this project; a preset goes to others.
  const effects = take.effects ? layer.effects.filter((e) => e.type !== "look") : [];
  const shape: Record<string, unknown> = {};
  if (take.shape && layer.type === "shape") {
    for (const key of ["trim", "dash", "wiggle", "repeat"] as const) {
      if (layer.props[key]) shape[key] = layer.props[key];
    }
  }

  // Times are kept from the first key that is taken.
  const taken = new Set<string>([
    ...(take.animators ? ["animators"] : []),
    ...(take.effects ? ["effects"] : []),
    ...(take.shape ? ["shape"] : []),
  ]);
  const inside = (p: Prop) =>
    (taken.has("animators") && p.path.startsWith("props.animators.")) ||
    (taken.has("effects") && p.path.startsWith("effects.")) ||
    (taken.has("shape") && /^props\.(trim|dash|wiggle|repeat)\./.test(p.path));
  const times = [
    ...tracks.flatMap((t) => t.keys.map((key) => key.t)),
    ...layerProps(layer)
      .filter(inside)
      .flatMap((p) => p.anim?.keys?.map((key) => key.t) ?? []),
  ];
  const from = times.length ? Math.min(...times) : 0;
  const duration = times.length ? round(Math.max(...times) - from) : 0;
  const shift = (node: unknown) =>
    eachAnim(node, (anim) =>
      anim.keys
        ? { ...anim, keys: anim.keys.map((key) => ({ ...key, t: round(key.t - from) })) }
        : anim,
    );
  // An entrance rests where it ends; everything else starts from where the layer is.
  const arriving = kind === "text-in" || kind === "layer-in";

  const data = {
    format: "rune.preset" as const,
    version: 1 as const,
    name,
    kind,
    duration,
    ...(tracks.length && {
      tracks: tracks.map(({ on, keys }) => {
        const rest = (arriving ? keys.at(-1) : keys[0]) as Keyframe<number | Vec2>;
        return {
          on,
          keys: relative(on, keys, rest.v, k).map((key) => ({ ...key, t: round(key.t - from) })),
        };
      }),
    }),
    ...(animators.length && {
      animators: animators.map(({ id: _, ...a }) =>
        eachAnim(shift(a), (anim, key) =>
          key === "position"
            ? mapAnim(anim, scalePair(1 / em))
            : key === "blur"
              ? mapAnim(anim, (v: number) => round(v / em))
              : anim,
        ),
      ),
    }),
    ...(effects.length && {
      effects: (effects as Effect[]).map(({ id: _, ...fx }) => ({
        ...fx,
        params: eachAnim(shift(fx.params), (anim, key) => {
          const spec = (EFFECTS[fx.type].params as Record<string, EffectParam>)[key];
          return spec?.kind === "number" && PIXEL_PARAMS.has(`${fx.type}.${key}`)
            ? mapAnim(anim, (v: number) => round(Math.min(spec.max, Math.max(spec.min, v / k))))
            : anim;
        }),
      })),
    }),
    ...(Object.keys(shape).length && { shape: shift(shape) }),
  };
  if (!tracks.length && !animators.length && !effects.length && !Object.keys(shape).length) {
    return { ok: false, message: "There is nothing to save." };
  }
  const parsed = OwnPresetSchema.safeParse(data);
  return parsed.success
    ? { ok: true, preset: parsed.data }
    : { ok: false, message: "This is too much for one preset." };
}
