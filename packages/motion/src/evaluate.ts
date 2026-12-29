import {
  type Animated,
  type BezierPath,
  type Composition,
  type CurvePoints,
  EFFECTS,
  type Effect,
  type EffectParam,
  type EffectType,
  isTokenRef,
  type Layer,
  type LayerBlendMode,
  type LayerProps,
  type Mask,
  type RuneDocument,
  resolveToken,
  type TextAnimator,
  type TransitionKind,
  type Vec2,
} from "@rune/document";
import { mediaTime } from "./audio.ts";
import { cuesAt } from "./captions.ts";
import { bindExpressions, numberAt, positionAt, vecAt } from "./expression/values.ts";
import { type FluidField, fluidMoment } from "./fluid.ts";
import { mixColor, parseHex, pathAt, type Rgba, sample } from "./interpolate.ts";
import { isAnimated } from "./keys.ts";
import { IDENTITY, invert, type Matrix, multiply, transformMatrix } from "./matrix.ts";
import type { ParticleField } from "./particles.ts";
import { sourceTime } from "./playback.ts";
import { repeatCopies } from "./repeat.ts";
import { type SceneFrame, sceneAt } from "./scene.ts";
import { type FrameSelector, selectorAt } from "./selector.ts";
import { type Steady, steadyOf } from "./stabilise.ts";
import { type TransitionSpan, transitionProgress, transitionSpans } from "./transition.ts";

/** Everything the renderer needs to draw one moment. Plain data: no keys, tokens or DOM. */
export interface Frame {
  compositionId: string;
  width: number;
  height: number;
  time: number;
  background: Rgba;
  /** Visible layers, bottom to top. Layers only used as a matte are not in the list. */
  layers: FrameLayer[];
}

export interface FrameLayer {
  id: string;
  /** Layer pixels to composition pixels, parents included. */
  matrix: Matrix;
  opacity: number;
  blend: LayerBlendMode;
  content: FrameContent;
  masks: FrameMask[];
  effects: FrameEffect[];
  matte?: { layer: FrameLayer; mode: "alpha" | "alpha-inverted" | "luma" | "luma-inverted" };
  motionBlur: boolean;
}

export interface FramePaint {
  fill: Rgba | null;
  gradient?: { type: "linear" | "radial"; angle: number; stops: { color: Rgba; at: number }[] };
  stroke: Rgba | null;
  strokeWidth: number;
  strokeCap: "butt" | "round" | "square";
  strokeJoin: "miter" | "round" | "bevel";
}

export type FrameContent =
  | {
      type: "shape";
      shape: LayerProps<"shape">["shape"];
      size: Vec2;
      radius: number;
      points: number;
      inner: number;
      path?: BezierPath;
      paint: FramePaint;
      trim?: { start: number; end: number; offset: number };
      dash?: { length: number; gap: number; offset: number };
      wiggle?: { size: number; detail: number; evolution: number; seed: number };
      /** Where each copy stands and how visible it is, first copy first. */
      copies?: { matrix: Matrix; opacity: number }[];
    }
  | {
      type: "text";
      text: string;
      /** Key in `dna.font`. */
      font: string;
      weight: number;
      italic: boolean;
      size: number;
      tracking: number;
      leading: number;
      align: "left" | "center" | "right";
      width?: number;
      /** Letter spacing or size is animated: letters move apart instead of being drawn again. */
      elastic: boolean;
      paint: FramePaint;
      animators: FrameTextAnimator[];
      path?: BezierPath;
      pathOffset: number;
      /** 0,0 is on the baseline of the last line instead of the first: subtitles. */
      fromBottom?: boolean;
      /** Drawn behind every line. */
      plate?: { color: Rgba; padding: number; radius: number };
    }
  | { type: "image" | "vector"; assetId: string }
  /** `time` is inside the file, in seconds. */
  /** `steady` moves the picture inside its frame. */
  | { type: "video"; assetId: string; time: number; steady?: Steady }
  | { type: "comp"; frame: Frame }
  | { type: "scene"; scene: SceneFrame }
  /** `from` is the layer the particles come from, as it looks when they begin. */
  | { type: "particles"; field: ParticleField; from?: EmitterLayer }
  | { type: "fluid"; field: FluidField }
  | FrameTransition
  | { type: "adjustment" };

/** Two clips on their way from one to the other, each drawn on its own and then mixed. */
export interface FrameTransition {
  type: "transition";
  kind: TransitionKind;
  from: FrameLayer | null;
  to: FrameLayer | null;
  /** Along the curve; a slide may overshoot. */
  progress: number;
  color: Rgba;
  /** Radians. */
  angle: number;
  softness: number;
}

export interface EmitterLayer {
  layer: FrameLayer;
  /** Pixels of that layer to pixels of the one it gives something off to. */
  matrix: Matrix;
}

/** One animator at one moment. `unitWeights` tells how strongly each unit takes it. */
export interface FrameTextAnimator {
  selector: FrameSelector;
  /** Added per unit, times its weight. Scale 1, opacity 1 and no colour change nothing. */
  position: Vec2;
  scale: Vec2;
  rotation: number;
  opacity: number;
  blur: number;
  tracking: number;
  fill: Rgba | null;
}

export interface FrameMask {
  mode: "add" | "subtract" | "intersect";
  inverted: boolean;
  path: BezierPath;
  feather: number;
  expansion: number;
  opacity: number;
}

export type FrameEffectValue = number | string | Rgba | Vec2 | CurvePoints;
/** Every parameter of the effect is present, defaults filled in. Colours are `Rgba`. */
export interface FrameEffect {
  type: EffectType;
  params: Record<string, FrameEffectValue>;
}

const CLEAR: Rgba = [0, 0, 0, 0];
const parsed = new Map<string, Rgba>();

export function resolveColor(doc: RuneDocument, value: unknown): Rgba {
  const raw = isTokenRef(value)
    ? (resolveToken(doc.dna, value.token) as { value?: string } | undefined)?.value
    : value;
  if (typeof raw !== "string" || !raw.startsWith("#")) return CLEAR;
  let color = parsed.get(raw);
  if (!color) {
    if (parsed.size > 5000) parsed.clear();
    color = parseHex(raw);
    parsed.set(raw, color);
  }
  return color;
}

export const colorAt = (doc: RuneDocument, value: Animated<LayerColor>, t: number): Rgba =>
  sample(
    value,
    t,
    (v) => resolveColor(doc, v),
    (a, b, k) => mixColor(resolveColor(doc, a.v), resolveColor(doc, b.v), k),
  );
type LayerColor = string | { token: string };

export const isVisibleAt = (layer: Pick<Layer, "start" | "end">, t: number) =>
  t >= layer.start - 1e-6 && t < layer.end - 1e-6;

const ownMatrix = ({ transform: f }: Layer, t: number) =>
  transformMatrix({
    anchor: vecAt(f.anchor, t),
    position: positionAt(f.position, t),
    scale: vecAt(f.scale, t),
    rotation: numberAt(f.rotation, t),
  });

/** Transform of what the layer follows: the space its position is given in. */
export function parentMatrix(comp: Composition, layer: Layer, t: number): Matrix {
  let matrix = IDENTITY;
  const seen = new Set([layer.id]);
  let id = layer.parentId;
  while (id && !seen.has(id)) {
    seen.add(id);
    const parent: Layer | undefined = comp.layers[id];
    if (!parent) break;
    matrix = multiply(ownMatrix(parent, t), matrix);
    id = parent.parentId;
  }
  return matrix;
}

export const layerMatrix = (comp: Composition, layer: Layer, t: number): Matrix =>
  multiply(parentMatrix(comp, layer, t), ownMatrix(layer, t));

function paintAt(doc: RuneDocument, p: LayerProps<"shape" | "text">, t: number): FramePaint {
  return {
    fill: p.fill && colorAt(doc, p.fill, t),
    ...(p.fillGradient && {
      gradient: {
        type: p.fillGradient.type,
        angle: p.fillGradient.angle ?? 180,
        stops: p.fillGradient.stops.map((s) => ({ color: resolveColor(doc, s.color), at: s.at })),
      },
    }),
    stroke: p.stroke && colorAt(doc, p.stroke, t),
    strokeWidth: numberAt(p.strokeWidth, t),
    strokeCap: p.strokeCap ?? "butt",
    strokeJoin: p.strokeJoin ?? "miter",
  };
}

/**
 * The layer that particles or smoke come from, as seen from the layer that gets them. Outside its
 * own time it looks as at its nearest end, so letters can turn to dust when they are over.
 */
export function emitterAt(
  doc: RuneDocument,
  comp: Composition,
  into: Layer,
  layerId: string,
  t: number,
  depth: number,
): EmitterLayer | null {
  const source = comp.layers[layerId];
  if (!source) return null;
  const last = Math.max(source.start, source.end - 1 / comp.fps);
  const layer = layerAt(doc, comp, source, Math.min(last, Math.max(source.start, t)), depth + 1);
  const back = invert(layerMatrix(comp, into, t));
  return layer && back && { layer, matrix: multiply(back, layer.matrix) };
}

function contentAt(
  doc: RuneDocument,
  comp: Composition,
  layer: Layer,
  t: number,
  depth: number,
  held = false,
): FrameContent | null {
  switch (layer.type) {
    case "shape": {
      const p = layer.props;
      return {
        type: "shape",
        shape: p.shape,
        size: vecAt(p.size, t),
        radius: numberAt(p.radius, t),
        points: numberAt(p.points, t),
        inner: numberAt(p.inner, t),
        ...(p.path && { path: pathAt(p.path, t) }),
        paint: paintAt(doc, p, t),
        ...(p.trim && {
          trim: {
            start: numberAt(p.trim.start, t),
            end: numberAt(p.trim.end, t),
            offset: numberAt(p.trim.offset, t),
          },
        }),
        ...(p.dash && {
          dash: {
            length: numberAt(p.dash.length, t),
            gap: numberAt(p.dash.gap, t),
            offset: numberAt(p.dash.offset, t),
          },
        }),
        ...(p.wiggle && {
          wiggle: {
            size: numberAt(p.wiggle.size, t),
            detail: numberAt(p.wiggle.detail, t),
            evolution: numberAt(p.wiggle.evolution, t),
            seed: p.wiggle.seed,
          },
        }),
        ...(p.repeat && {
          copies: repeatCopies({
            copies: numberAt(p.repeat.copies, t),
            offset: numberAt(p.repeat.offset, t),
            position: vecAt(p.repeat.position, t),
            scale: vecAt(p.repeat.scale, t),
            rotation: numberAt(p.repeat.rotation, t),
            fade: numberAt(p.repeat.fade, t),
          }),
        }),
      };
    }
    case "text": {
      const p = layer.props;
      return {
        type: "text",
        text: p.text,
        font: p.font.token.slice("font.".length),
        weight: p.weight,
        italic: p.italic ?? false,
        size: numberAt(p.size, t),
        tracking: numberAt(p.tracking, t),
        leading: numberAt(p.leading, t),
        align: p.align,
        ...(p.width !== undefined && { width: p.width }),
        elastic: [p.tracking, p.size].some((a) => isAnimated(a) || a.expr !== undefined),
        paint: paintAt(doc, p, t),
        animators: (p.animators ?? []).flatMap((a) => (a.off ? [] : [animatorAt(doc, a, t)])),
        ...(p.path && { path: pathAt(p.path, t) }),
        pathOffset: p.pathOffset ? numberAt(p.pathOffset, t) : 0,
      };
    }
    case "captions":
      return captionsAt(doc, layer.props, t - layer.start + layer.props.offset);
    case "image":
    case "vector":
      return { type: layer.type, assetId: layer.props.assetId };
    case "video": {
      const asset = doc.assets[layer.props.assetId];
      if (asset?.kind !== "video") return null;
      // A transition may need more than the file has: its first or last picture stands still.
      const time =
        mediaTime(layer, asset.storage.duration, t) ??
        // Along a curve a clip runs into the ends of its file, where the picture stays.
        (held || layer.props.time
          ? sourceTime(layer, t) <= 0
            ? 0
            : lastPicture(asset.storage)
          : null);
      if (time === null) return null;
      const { stabilise } = layer.props;
      const camera = stabilise && asset.cameraPaths?.[stabilise.path];
      const { width, height } = asset.storage;
      return {
        type: "video",
        assetId: asset.id,
        time,
        ...(camera && { steady: steadyOf(stabilise, camera, width, height) }),
      };
    }
    case "comp": {
      const nested = doc.compositions?.[layer.props.compId];
      if (!nested || depth >= 32) return null;
      let time = sourceTime(layer, t);
      if (held || layer.props.time)
        time = Math.max(0, Math.min(time, nested.duration - 1 / nested.fps));
      if (time < 0 || time >= nested.duration) return null;
      return { type: "comp", frame: frameAt(doc, nested, time, depth + 1) };
    }
    case "scene": {
      const { sceneId, cameraId, width, height } = layer.props;
      const scene = doc.scenes?.[sceneId];
      const time = sourceTime(layer, t);
      if (!scene || depth >= 32) return null;
      return {
        type: "scene",
        scene: sceneAt(doc, scene, time, { width, height, ...(cameraId && { cameraId }) }, depth),
      };
    }
    case "particles": {
      const { props } = layer;
      const { shape } = props.emitter;
      const begin = layer.start - (props.prewarm ?? 0);
      const from =
        shape.kind === "layer" && depth < 32
          ? emitterAt(doc, comp, layer, shape.layerId, begin, depth)
          : null;
      return {
        type: "particles",
        field: {
          layerId: layer.id,
          begin,
          time: Math.max(begin, t),
          props,
          colors: props.colorOverLife.map((s) => ({ t: s.t, v: resolveColor(doc, s.v) })),
        },
        ...(from && { from }),
      };
    }
    case "fluid": {
      const { width, height, detail, look, prewarm = 0 } = layer.props;
      const begin = layer.start - prewarm;
      return {
        type: "fluid",
        field: {
          layerId: layer.id,
          begin,
          ...fluidMoment(begin, t),
          width,
          height,
          detail,
          look: {
            colors: look.colors.map((s) => ({ t: s.t, v: resolveColor(doc, s.v) })),
            by: look.by,
            cover: numberAt(look.cover, t),
            ...(look.light && {
              light: {
                direction: numberAt(look.light.direction, t),
                amount: numberAt(look.light.amount, t),
                color: colorAt(doc, look.light.color, t),
              },
            }),
            glow: numberAt(look.glow, t),
          },
        },
      };
    }
    case "adjustment":
      return { type: "adjustment" };
    case "audio":
    case "null":
      return null;
  }
}

function captionsAt(doc: RuneDocument, p: LayerProps<"captions">, t: number): FrameContent | null {
  const text = p.burn
    ? cuesAt(p.cues, t)
        .map((c) => c.text)
        .join("\n")
    : "";
  if (!text.trim()) return null;
  return {
    type: "text",
    text,
    font: p.font.token.slice("font.".length),
    weight: p.weight,
    italic: p.italic ?? false,
    size: p.size,
    tracking: 0,
    leading: p.leading,
    align: p.align,
    width: p.width,
    elastic: false,
    paint: {
      fill: resolveColor(doc, p.fill),
      stroke: p.outline ? resolveColor(doc, p.outline.color) : null,
      strokeWidth: p.outline?.width ?? 0,
      strokeCap: "round",
      strokeJoin: "round",
    },
    animators: [],
    pathOffset: 0,
    fromBottom: true,
    ...(p.plate && { plate: { ...p.plate, color: resolveColor(doc, p.plate.color) } }),
  };
}

const lastPicture = ({ duration, fps }: { duration: number; fps: number }) =>
  Math.max(0, duration - 1 / Math.max(1, fps));

function animatorAt(doc: RuneDocument, a: TextAnimator, t: number): FrameTextAnimator {
  return {
    selector: selectorAt(a.selector, t),
    position: a.position ? vecAt(a.position, t) : [0, 0],
    scale: a.scale ? vecAt(a.scale, t) : [1, 1],
    rotation: a.rotation ? numberAt(a.rotation, t) : 0,
    opacity: a.opacity ? numberAt(a.opacity, t) : 1,
    blur: a.blur ? numberAt(a.blur, t) : 0,
    tracking: a.tracking ? numberAt(a.tracking, t) : 0,
    fill: a.fill ? colorAt(doc, a.fill, t) : null,
  };
}

const maskAt = (mask: Mask, t: number): FrameMask[] =>
  mask.mode === "none"
    ? []
    : [
        {
          mode: mask.mode,
          inverted: mask.inverted ?? false,
          path: pathAt(mask.path, t),
          feather: numberAt(mask.feather, t),
          expansion: numberAt(mask.expansion, t),
          opacity: numberAt(mask.opacity, t),
        },
      ];

export function effectAt(doc: RuneDocument, effect: Effect, t: number): FrameEffect {
  const given = effect.params as Record<string, unknown>;
  const params: Record<string, FrameEffectValue> = {};
  for (const [key, spec] of Object.entries(EFFECTS[effect.type].params) as [
    string,
    EffectParam,
  ][]) {
    const value = given[key];
    switch (spec.kind) {
      case "number":
        params[key] = value ? numberAt(value as Animated<number>, t) : spec.default;
        break;
      case "color":
        params[key] = value
          ? colorAt(doc, value as Animated<LayerColor>, t)
          : resolveColor(doc, spec.default);
        break;
      case "point":
        params[key] = value ? vecAt(value as Animated<Vec2>, t) : spec.default;
        break;
      case "choice":
        params[key] = (value as string | undefined) ?? spec.default;
        break;
      case "asset":
        params[key] = (value as string | undefined) ?? "";
        break;
      case "curve":
        params[key] = (value as CurvePoints | undefined) ?? [
          [0, 0],
          [1, 1],
        ];
    }
  }
  return { type: effect.type, params };
}

function layerAt(
  doc: RuneDocument,
  comp: Composition,
  layer: Layer,
  t: number,
  depth: number,
  /** Drawn outside its own time, because a transition reaches there. */
  held = false,
): FrameLayer | null {
  if (!held && !isVisibleAt(layer, t)) return null;
  const content = contentAt(doc, comp, layer, t, depth, held);
  if (!content) return null;
  const matteLayer = layer.matte && comp.layers[layer.matte.layerId];
  // A matte outside its own time shows nothing, so an inverted one shows everything.
  const matte = matteLayer ? layerAt(doc, comp, matteLayer, t, depth) : null;
  if (matteLayer && !matte && !layer.matte?.mode.endsWith("inverted")) return null;
  return {
    id: layer.id,
    matrix: layerMatrix(comp, layer, t),
    opacity: numberAt(layer.transform.opacity, t),
    blend: layer.blend,
    content,
    masks: layer.masks.flatMap((m) => maskAt(m, t)),
    effects: layer.effects.flatMap((e) => (e.off ? [] : [effectAt(doc, e, t)])),
    ...(matte && layer.matte && { matte: { layer: matte, mode: layer.matte.mode } }),
    motionBlur: comp.motionBlur.enabled && (layer.motionBlur ?? false),
  };
}

function transitionLayer(
  doc: RuneDocument,
  span: TransitionSpan,
  from: FrameLayer | null,
  to: FrameLayer | null,
  t: number,
): FrameLayer | null {
  if (!from && !to) return null;
  const { settings: s, owner } = span;
  const plain = (l: FrameLayer | null) => l && { ...l, blend: "normal" as const };
  return {
    // Its own name: the clips inside keep theirs.
    id: `${owner.id}:transition`,
    matrix: IDENTITY,
    opacity: 1,
    blend: owner.blend,
    content: {
      type: "transition",
      kind: s.kind,
      from: plain(from),
      to: plain(to),
      progress: transitionProgress(span, t),
      color: resolveColor(doc, s.color ?? "#000000"),
      angle: ((s.angle ?? 0) * Math.PI) / 180,
      softness: s.softness ?? 0,
    },
    masks: [],
    effects: [],
    motionBlur: false,
  };
}

/** A layer with all that is drawn as part of it: mattes and the clips of a transition. */
export function* familyOf(layer: FrameLayer): Generator<FrameLayer> {
  yield layer;
  if (layer.matte) yield* familyOf(layer.matte.layer);
  if (layer.content.type !== "transition") return;
  if (layer.content.from) yield* familyOf(layer.content.from);
  if (layer.content.to) yield* familyOf(layer.content.to);
}

/** The composition at `t` seconds. */
export function frameAt(doc: RuneDocument, comp: Composition, t: number, depth = 0): Frame {
  bindExpressions(doc);
  const mattes = new Set<string>();
  let solo = false;
  for (const l of Object.values(comp.layers)) {
    if (l.matte) mattes.add(l.matte.layerId);
    solo ||= Boolean(l.solo);
  }
  const layers: FrameLayer[] = [];
  const shown = (l: Layer) => !l.hidden && !mattes.has(l.id) && (!solo || Boolean(l.solo));
  /** Both clips of a transition are drawn where the upper of them lies. */
  const passing = new Map<string, TransitionSpan | null>();
  for (const span of transitionSpans(comp)) {
    if (t < span.start - 1e-6 || t >= span.end - 1e-6) continue;
    const ids = [span.from, span.to].flatMap((l) => (l ? [l.id] : []));
    ids.sort((a, b) => comp.layerOrder.indexOf(a) - comp.layerOrder.indexOf(b));
    ids.forEach((id, i) => {
      passing.set(id, i === ids.length - 1 ? span : null);
    });
  }
  for (const id of comp.layerOrder) {
    const layer = comp.layers[id];
    const span = passing.get(id);
    if (span) {
      const side = (l: Layer | null) =>
        l && shown(l) ? layerAt(doc, comp, l, t, depth, true) : null;
      const mixed = transitionLayer(doc, span, side(span.from), side(span.to), t);
      if (mixed) layers.push(mixed);
    }
    if (!layer || span !== undefined || !shown(layer)) continue;
    const drawn = layerAt(doc, comp, layer, t, depth);
    if (drawn && (drawn.opacity > 0 || drawn.content.type === "adjustment")) layers.push(drawn);
  }
  return {
    compositionId: comp.id,
    width: comp.width,
    height: comp.height,
    time: t,
    background: resolveColor(doc, comp.background),
    layers,
  };
}

export const frameCount = (comp: Pick<Composition, "duration" | "fps">) =>
  Math.max(1, Math.round(comp.duration * comp.fps));
