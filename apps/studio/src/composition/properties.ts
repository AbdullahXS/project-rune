import {
  type Animated,
  type Composition,
  EFFECTS,
  type EffectParam,
  type Layer,
  type RuneDocument,
  type Vec2,
  type Vec3,
} from "@rune/document";
import {
  colorAt,
  numberAt,
  type Position3,
  pathAt,
  position3At,
  positionAt,
  vec3At,
  vecAt,
} from "@rune/motion";
import { sceneProps, splitScenePath } from "./scene/props.ts";
import { simulationProps } from "./simulation/props.ts";

/** Every animatable value of a layer as one flat list: what the timeline and inspector show. */

export type PropKind = "number" | "vec2" | "position" | "vec3" | "position3" | "color" | "path";

export interface Prop {
  /** Path for `layer.set`. */
  path: string;
  label: string;
  group: string;
  kind: PropKind;
  /** Undefined while an optional parameter still has its default. */
  anim: Animated<unknown> | undefined;
  fallback: unknown;
  /** Range of the stored value. */
  min?: number;
  max?: number;
  /** Shown value = stored × scale. */
  scale?: number;
  unit?: string;
  /** One press of an arrow key, in shown units. */
  step?: number;
  /** An optional value that comes to this, still and without a formula, is taken out again. */
  unset?: number;
  /** Names of the numbers of a pair or a place in space. */
  axes?: [string, string] | [string, string, string];
  /** The object it belongs to is locked. */
  locked?: boolean;
}

/** What to store: nothing for an optional value that is back at what it is without being set. */
export const worthKeeping = (prop: Prop, anim: Animated<unknown>) =>
  prop.unset !== undefined && anim.v === prop.unset && !anim.keys?.length && !anim.expr
    ? undefined
    : anim;

/** A property's name as said aloud: its group first, unless the label says enough. */
export const propName = (p: Prop) =>
  // An object of a scene may be called "Text" too; its name always belongs to it.
  ["Transform", "Shape", "Text"].includes(p.group) && !splitScenePath(p.path)
    ? p.label
    : `${p.group} ${p.label}`;

type Extra = Partial<
  Pick<Prop, "min" | "max" | "scale" | "unit" | "step" | "unset" | "axes" | "fallback" | "group">
>;

const XY: [string, string] = ["X", "Y"];
const prop = (
  path: string,
  label: string,
  kind: PropKind,
  anim: Animated<unknown> | undefined,
  extra: Extra = {},
): Prop => ({
  path,
  label,
  kind,
  anim,
  group: extra.group ?? "Transform",
  fallback: extra.fallback ?? anim?.v,
  ...extra,
});

export const TRANSFORM_PATHS = {
  anchor: "transform.anchor",
  position: "transform.position",
  scale: "transform.scale",
  rotation: "transform.rotation",
  opacity: "transform.opacity",
} as const;

function transformProps({ type, transform: f }: Layer): Prop[] {
  // Sound has no place in the picture.
  if (type === "audio") return [];
  return [
    prop(TRANSFORM_PATHS.anchor, "Anchor", "vec2", f.anchor, { axes: XY }),
    prop(TRANSFORM_PATHS.position, "Position", "position", f.position, { axes: XY }),
    prop(TRANSFORM_PATHS.scale, "Scale", "vec2", f.scale, {
      scale: 100,
      unit: "%",
      axes: XY,
    }),
    prop(TRANSFORM_PATHS.rotation, "Rotation", "number", f.rotation, { unit: "°" }),
    prop(TRANSFORM_PATHS.opacity, "Opacity", "number", f.opacity, {
      min: 0,
      max: 1,
      scale: 100,
      unit: "%",
    }),
  ];
}

const percent = { min: 0, max: 1, scale: 100, unit: "%" } as const;

/** The moment of the source, once it runs along a curve of its own. */
const timeProps = (time: Animated<number> | undefined): Prop[] =>
  time
    ? [
        prop("props.time", "Time", "number", time, {
          group: "Source",
          min: 0,
          max: 360000,
          unit: "s",
          step: 0.1,
        }),
      ]
    : [];

function typeProps(layer: Layer): Prop[] {
  if (layer.type === "video" || layer.type === "audio") {
    const extra = { group: "Sound", min: 0, max: 8, scale: 100, unit: "%" };
    return [
      ...timeProps(layer.props.time),
      prop("props.volume", "Volume", "number", layer.props.volume, extra),
      prop("props.pan", "Balance", "number", layer.props.pan ?? { v: 0 }, {
        group: "Sound",
        min: -1,
        max: 1,
        scale: 100,
        unit: "%",
        unset: 0,
      }),
    ];
  }
  if (layer.type === "comp" || layer.type === "scene") return timeProps(layer.props.time);
  if (layer.type !== "shape" && layer.type !== "text") return [];
  const out: Prop[] = [];
  const add = (
    key: string,
    label: string,
    kind: PropKind,
    anim: Animated<unknown> | undefined | null,
    extra: Extra = {},
  ) => {
    if (!anim) return;
    out.push(
      prop(`props.${key}`, label, kind, anim, {
        group: layer.type === "shape" ? "Shape" : "Text",
        ...extra,
      }),
    );
  };
  if (layer.type === "shape") {
    const p = layer.props;
    add("size", "Size", "vec2", p.size, { min: 0, axes: ["W", "H"] });
    if (p.shape !== "ellipse" && p.shape !== "path") {
      add("radius", "Roundness", "number", p.radius, { min: 0, max: 100000 });
    }
    if (p.shape === "polygon" || p.shape === "star") {
      add("points", "Points", "number", p.points, { min: 3, max: 200 });
    }
    if (p.shape === "star") add("inner", "Inner radius", "number", p.inner, percent);
    if (p.shape === "path") add("path", "Path", "path", p.path);
  } else {
    const p = layer.props;
    add("size", "Font size", "number", p.size, { min: 1, max: 5000 });
    add("tracking", "Tracking", "number", p.tracking, {
      min: -1,
      max: 20,
      scale: 1000,
    });
    add("leading", "Line height", "number", p.leading, { min: 0.1, max: 10, step: 0.05 });
    add("path", "Path", "path", p.path);
    if (p.path) {
      add("pathOffset", "Path offset", "number", p.pathOffset ?? { v: 0 }, {
        min: -10,
        max: 10,
        scale: 100,
        unit: "%",
      });
    }
  }
  const p = layer.props;
  add("fill", "Fill", "color", p.fill);
  add("stroke", "Stroke", "color", p.stroke);
  add("strokeWidth", "Stroke width", "number", p.strokeWidth, { min: 0, max: 100000 });
  if (layer.type === "shape") shapeOperators(layer.props, add);
  if (layer.type === "shape" && layer.props.trim) {
    const t = layer.props.trim;
    add("trim.start", "Trim start", "number", t.start, percent);
    add("trim.end", "Trim end", "number", t.end, percent);
    add("trim.offset", "Trim offset", "number", t.offset, {
      min: -1000,
      max: 1000,
      scale: 100,
      unit: "%",
    });
  }
  return out;
}

type Add = (
  key: string,
  label: string,
  kind: PropKind,
  anim: Animated<unknown> | undefined | null,
  extra?: Extra,
) => void;

/** Dashes, the living outline and repeated copies, when the shape has them. */
function shapeOperators(p: Extract<Layer, { type: "shape" }>["props"], add: Add) {
  const length = { min: 0, max: 100000 };
  if (p.dash) {
    add("dash.length", "Dash length", "number", p.dash.length, length);
    add("dash.gap", "Dash gap", "number", p.dash.gap, length);
    add("dash.offset", "Dash offset", "number", p.dash.offset, { min: -1e6, max: 1e6 });
  }
  if (p.wiggle) {
    add("wiggle.size", "Wiggle size", "number", p.wiggle.size, length);
    add("wiggle.detail", "Wiggle detail", "number", p.wiggle.detail, { min: 1, max: 200 });
    add("wiggle.evolution", "Evolution", "number", p.wiggle.evolution, {
      min: -1000,
      max: 1000,
      step: 0.1,
    });
  }
  const r = p.repeat;
  if (!r) return;
  add("repeat.copies", "Copies", "number", r.copies, { min: 0, max: 500 });
  add("repeat.offset", "Copy offset", "number", r.offset, { min: -1000, max: 1000, step: 0.1 });
  add("repeat.position", "Copy position", "vec2", r.position, { axes: XY });
  add("repeat.scale", "Copy scale", "vec2", r.scale, { scale: 100, unit: "%", axes: XY });
  add("repeat.rotation", "Copy rotation", "number", r.rotation, { unit: "°" });
  add("repeat.fade", "Last opacity", "number", r.fade, percent);
}

/** What one animator changes, in the order it is offered. */
export const ANIMATOR_PROPS = {
  position: { label: "Position", kind: "vec2", extra: { axes: XY } },
  scale: { label: "Scale", kind: "vec2", extra: { scale: 100, unit: "%", axes: XY } },
  rotation: { label: "Rotation", kind: "number", extra: { unit: "°" } },
  opacity: { label: "Opacity", kind: "number", extra: percent },
  blur: { label: "Blur", kind: "number", extra: { min: 0, max: 500 } },
  tracking: { label: "Tracking", kind: "number", extra: { min: -1, max: 20, scale: 1000 } },
  fill: { label: "Colour", kind: "color", extra: {} },
} as const satisfies Record<string, { label: string; kind: PropKind; extra: Extra }>;
export type AnimatorProp = keyof typeof ANIMATOR_PROPS;
export const ANIMATOR_KEYS = Object.keys(ANIMATOR_PROPS) as AnimatorProp[];

function animatorProps(layer: Layer): Prop[] {
  if (layer.type !== "text") return [];
  return (layer.props.animators ?? []).flatMap((a) => {
    const at = `props.animators.${a.id}`;
    const group = a.name;
    const s = a.selector;
    const range = { group, scale: 100, unit: "%" };
    return [
      prop(`${at}.selector.start`, "Start", "number", s.start, { ...range, min: 0, max: 1 }),
      prop(`${at}.selector.end`, "End", "number", s.end, { ...range, min: 0, max: 1 }),
      prop(`${at}.selector.offset`, "Offset", "number", s.offset, { ...range, min: -2, max: 2 }),
      prop(`${at}.selector.amount`, "Amount", "number", s.amount, { ...range, min: -1, max: 1 }),
      ...ANIMATOR_KEYS.flatMap((key) => {
        const anim = a[key] as Animated<unknown> | undefined;
        const spec = ANIMATOR_PROPS[key];
        return anim
          ? [prop(`${at}.${key}`, spec.label, spec.kind, anim, { group, ...spec.extra })]
          : [];
      }),
    ];
  });
}

export const maskLabel = (layer: Layer, index: number) =>
  layer.masks[index]?.name ?? `Mask ${index + 1}`;

function maskProps(layer: Layer): Prop[] {
  return layer.masks.flatMap((mask, i) => {
    const group = maskLabel(layer, i);
    const at = `masks.${mask.id}`;
    return [
      prop(`${at}.path`, "Path", "path", mask.path, { group }),
      prop(`${at}.feather`, "Feather", "number", mask.feather, { group, min: 0, max: 2000 }),
      prop(`${at}.expansion`, "Expansion", "number", mask.expansion, {
        group,
        min: -2000,
        max: 2000,
      }),
      prop(`${at}.opacity`, "Opacity", "number", mask.opacity, { group, ...percent }),
    ];
  });
}

export function effectParams(effect: Layer["effects"][number]): [string, EffectParam, unknown][] {
  const given = effect.params as Record<string, unknown>;
  return Object.entries(EFFECTS[effect.type].params as Record<string, EffectParam>).map(
    ([key, spec]) => [key, spec, given[key]],
  );
}

function effectProps(layer: Layer): Prop[] {
  return layer.effects.flatMap((effect) =>
    effectParams(effect).flatMap(([key, spec, value]): Prop[] => {
      const path = `effects.${effect.id}.params.${key}`;
      const group = EFFECTS[effect.type].label;
      const anim = value as Animated<unknown> | undefined;
      if (spec.kind === "number") {
        const share = spec.min >= -1 && spec.max <= 2 && spec.step === 0.01;
        return [
          prop(path, spec.label, "number", anim, {
            group,
            fallback: spec.default,
            min: spec.min,
            max: spec.max,
            ...(share ? { scale: 100, unit: "%" } : spec.step && { step: spec.step }),
          }),
        ];
      }
      if (spec.kind === "color") {
        return [prop(path, spec.label, "color", anim, { group, fallback: spec.default })];
      }
      if (spec.kind === "point") {
        return [
          prop(path, spec.label, "vec2", anim, {
            group,
            fallback: spec.default,
            scale: 100,
            unit: "%",
            axes: XY,
          }),
        ];
      }
      return [];
    }),
  );
}

export const layerProps = (layer: Layer): Prop[] => [
  ...transformProps(layer),
  ...typeProps(layer),
  ...simulationProps(layer),
  ...animatorProps(layer),
  ...maskProps(layer),
  ...effectProps(layer),
  ...sceneProps(layer),
];

export const propAt = (layer: Layer, path: string): Prop | undefined =>
  layerProps(layer).find((p) => p.path === path);

export const animOf = (p: Prop): Animated<unknown> => p.anim ?? { v: p.fallback };

export const isKeyed = (p: Prop) => (p.anim?.keys?.length ?? 0) > 0;

/** The value at `t`: a number, a pair, a hex colour or a path. */
export function valueAt(doc: RuneDocument, p: Prop, t: number): unknown {
  const anim = animOf(p);
  switch (p.kind) {
    case "number":
      return numberAt(anim as Animated<number>, t);
    case "vec2":
      return vecAt(anim as Animated<Vec2>, t);
    case "position":
      return positionAt(anim as Animated<Vec2>, t);
    case "vec3":
      return vec3At(anim as Animated<Vec3>, t);
    case "position3":
      return position3At(anim as Position3, t);
    case "path":
      return pathAt(anim as Parameters<typeof pathAt>[0], t);
    case "color": {
      // A value that does not move keeps its token.
      if (!anim.keys) return anim.v;
      const [r, g, b, a] = colorAt(doc, anim as Animated<string>, t);
      const hex = (v: number) =>
        Math.round(v * 255)
          .toString(16)
          .padStart(2, "0");
      return `#${hex(r)}${hex(g)}${hex(b)}${a < 1 ? hex(a) : ""}`;
    }
  }
}

/**
 * Property rows a layer shows for a choice made with the twirl or P, S, R, T, A and U. A scene has
 * hundreds of values, so of those only the picked objects' and the animated ones are listed.
 */
export function shownProps(
  layer: Layer,
  shown: "all" | "animated" | readonly string[],
  objects: readonly string[] = [],
): Prop[] {
  const all = layerProps(layer);
  if (shown === "all") {
    return all.filter((p) => {
      const at = splitScenePath(p.path);
      return !at || isKeyed(p) || (at.target === "object" && objects.includes(at.id));
    });
  }
  if (shown === "animated") return all.filter(isKeyed);
  return all.filter((p) => shown.includes(p.path));
}

export const layersTopDown = (comp: Composition): Layer[] =>
  [...comp.layerOrder]
    .reverse()
    .flatMap((id) => (comp.layers[id] ? [comp.layers[id] as Layer] : []));
