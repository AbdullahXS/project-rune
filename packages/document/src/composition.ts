import { createId, type IdFactory } from "./ids.ts";
import { sceneAssets, sceneCompositions } from "./scene.ts";
import type { Animated, Vec2 } from "./schema/animation.ts";
import type { Composition, Layer, LayerOf, LayerProps, LayerType } from "./schema/composition.ts";
import type { RuneDocument } from "./schema/document.ts";
import { EFFECTS, type Effect, type EffectOf, type EffectType } from "./schema/effects.ts";
import type { FluidSource } from "./schema/simulation.ts";
import type { TextAnimator } from "./schema/type-animation.ts";
import { visitTokenRefs } from "./tokens.ts";

/** Builders for valid compositions, layers and effects. They return data; operations store it. */

export const still = <T>(v: T): Animated<T> => ({ v });

export function createComposition(
  options: { ids?: IdFactory } & Partial<Omit<Composition, "id" | "layers" | "layerOrder">> = {},
): Composition {
  const { ids = createId, ...set } = options;
  return {
    id: ids("k"),
    name: "Composition",
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 10,
    background: "#000000",
    motionBlur: { enabled: true, shutter: 180, samples: 32 },
    ...set,
    layers: {},
    layerOrder: [],
  };
}

const TYPE_NAMES: Record<LayerType, string> = {
  shape: "Shape",
  text: "Text",
  image: "Picture",
  vector: "Drawing",
  video: "Footage",
  audio: "Sound",
  comp: "Composition",
  scene: "3D scene",
  particles: "Particles",
  fluid: "Smoke",
  captions: "Subtitles",
  adjustment: "Adjustment",
  null: "Controller",
};

const DEFAULT_LAYER_PROPS: { [T in LayerType]: Partial<LayerProps<T>> } = {
  shape: {
    shape: "rect",
    size: { v: [400, 400] },
    radius: { v: 0 },
    points: { v: 5 },
    inner: { v: 0.5 },
    fill: { v: "#ffffff" },
    stroke: null,
    strokeWidth: { v: 0 },
  },
  text: {
    text: "Text",
    font: { token: "font.display" },
    weight: 600,
    size: { v: 120 },
    tracking: { v: 0 },
    leading: { v: 1.1 },
    align: "center",
    fill: { v: "#ffffff" },
    stroke: null,
    strokeWidth: { v: 0 },
  },
  image: {},
  vector: {},
  video: { offset: 0, speed: 1, volume: { v: 1 }, fadeIn: 0, fadeOut: 0 },
  audio: { offset: 0, speed: 1, volume: { v: 1 }, fadeIn: 0, fadeOut: 0 },
  comp: { offset: 0, speed: 1 },
  scene: { width: 1920, height: 1080, offset: 0, speed: 1 },
  particles: {
    seed: 1,
    emitter: { shape: { kind: "point" }, position: { v: [0, 0] } },
    rate: { v: 60 },
    life: [1.5, 3],
    speed: [120, 260],
    direction: { v: -90 },
    spread: { v: 60 },
    look: { kind: "circle", softness: 0.5 },
    size: [6, 18],
    colorOverLife: [{ t: 0, v: "#ffffff" }],
    opacityOverLife: [
      { t: 0, v: 0 },
      { t: 0.1, v: 1 },
      { t: 0.7, v: 1 },
      { t: 1, v: 0 },
    ],
    overlap: "normal",
    max: 20000,
  },
  fluid: {
    width: 1920,
    height: 1080,
    detail: 384,
    seed: 1,
    sources: [],
    lift: { v: 500 },
    wind: { v: [0, 0] },
    swirl: { v: 0.35 },
    turbulence: { v: 120 },
    fade: { v: 0.35 },
    cool: { v: 0.6 },
    slow: { v: 0.1 },
    look: {
      colors: [
        { t: 0, v: "#8d96a3" },
        { t: 1, v: "#ffffff" },
      ],
      by: "density",
      cover: { v: 3 },
      light: { direction: { v: -60 }, amount: { v: 0.7 }, color: { v: "#ffffff" } },
      glow: { v: 0 },
    },
  },
  captions: {
    cues: [],
    offset: 0,
    burn: true,
    font: { token: "font.body" },
    weight: 600,
    size: 48,
    leading: 1.25,
    align: "center",
    width: 1600,
    fill: "#ffffff",
    outline: { color: "#000000", width: 4 },
  },
  adjustment: {},
  null: {},
};

type LayerOptions<T extends LayerType> = Partial<
  Omit<LayerOf<T>, "id" | "type" | "props" | "transform">
> & {
  ids?: IdFactory;
  props?: Partial<LayerProps<T>>;
  transform?: Partial<Layer["transform"]>;
};

/** A layer in the middle of the composition, visible for its whole duration. */
export function createLayer<T extends LayerType>(
  comp: Pick<Composition, "width" | "height" | "duration">,
  type: T,
  options: LayerOptions<T> = {},
): LayerOf<T> {
  const { ids = createId, props, transform, ...set } = options;
  const centre: Vec2 = [comp.width / 2, comp.height / 2];
  return {
    id: ids("l"),
    type,
    name: TYPE_NAMES[type],
    start: 0,
    end: comp.duration,
    blend: "normal",
    masks: [],
    effects: [],
    ...set,
    transform: {
      anchor: { v: [0, 0] },
      position: { v: centre },
      scale: { v: [1, 1] },
      rotation: { v: 0 },
      opacity: { v: 1 },
      ...transform,
    },
    props: { ...structuredClone(DEFAULT_LAYER_PROPS[type]), ...props },
  } as unknown as LayerOf<T>;
}

/** An effect with every animatable parameter written out at its default. */
export function createEffect<T extends EffectType>(
  type: T,
  params: EffectOf<T>["params"] = {},
  ids: IdFactory = createId,
): EffectOf<T> {
  const defaults: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(EFFECTS[type].params)) {
    if (spec.kind === "asset") continue;
    if (spec.kind === "choice") defaults[key] = spec.default;
    else if (spec.kind === "curve") {
      defaults[key] = [
        [0, 0],
        [1, 1],
      ];
    } else defaults[key] = { v: structuredClone(spec.default) };
  }
  return { id: ids("e"), type, params: { ...defaults, ...params } } as EffectOf<T>;
}

/** Letters that arrive one after another, once `offset` is animated from 0 to 1. */
export function createTextAnimator(
  set: Partial<Omit<TextAnimator, "id" | "selector">> & {
    selector?: Partial<TextAnimator["selector"]>;
  } = {},
  ids: IdFactory = createId,
): TextAnimator {
  const { selector, ...rest } = set;
  return {
    id: ids("x"),
    name: "Animator",
    ...rest,
    selector: {
      unit: "letter",
      start: { v: 0 },
      end: { v: 1 },
      offset: { v: 0 },
      amount: { v: 1 },
      shape: "square",
      ...selector,
    },
  };
}

/** Where a layer names the layers that its particles or smoke come from. */
export function sourceLayers(layer: Layer): { layerId: string }[] {
  if (layer.type === "particles") {
    const { shape } = layer.props.emitter;
    return shape.kind === "layer" ? [shape] : [];
  }
  if (layer.type !== "fluid") return [];
  return layer.props.sources.filter((s): s is typeof s & { layerId: string } => Boolean(s.layerId));
}

/** What layers get their particles or smoke from is going: a point or an ellipse takes its place. */
export function releaseSources(layer: Layer, gone: ReadonlySet<string>): void {
  if (layer.type === "particles") {
    const { emitter } = layer.props;
    if (emitter.shape.kind === "layer" && gone.has(emitter.shape.layerId)) {
      emitter.shape = { kind: "point" };
    }
  }
  if (layer.type === "fluid") {
    for (const s of layer.props.sources) if (s.layerId && gone.has(s.layerId)) delete s.layerId;
  }
}

/** A place that gives off smoke or fire. */
export function createFluidSource(
  set: Partial<Omit<FluidSource, "id">> = {},
  ids: IdFactory = createId,
): FluidSource {
  return {
    id: ids("u"),
    name: "Source",
    position: { v: [0, 0] },
    size: { v: [160, 80] },
    amount: { v: 3 },
    heat: { v: 1 },
    push: { v: [0, 0] },
    ...set,
  };
}

/**
 * Copies of layers with new ids for themselves, their masks and effects. Parents and mattes among
 * the copied layers point at the copies; others are kept.
 */
export function copyLayers(layers: readonly Layer[], ids: IdFactory = createId): Layer[] {
  const map = new Map(layers.map((l) => [l.id, ids("l")]));
  return layers.map((source) => {
    const layer = structuredClone(source);
    layer.id = map.get(source.id) as string;
    if (layer.parentId) layer.parentId = map.get(layer.parentId) ?? layer.parentId;
    if (layer.matte) layer.matte.layerId = map.get(layer.matte.layerId) ?? layer.matte.layerId;
    const { transitionIn } = layer;
    if (transitionIn?.from) transitionIn.from = map.get(transitionIn.from) ?? transitionIn.from;
    for (const mask of layer.masks) mask.id = ids("m");
    for (const effect of layer.effects as Effect[]) effect.id = ids("e");
    if (layer.type === "text") for (const a of layer.props.animators ?? []) a.id = ids("x");
    if (layer.type === "fluid") for (const s of layer.props.sources) s.id = ids("u");
    for (const from of sourceLayers(layer)) from.layerId = map.get(from.layerId) ?? from.layerId;
    return layer;
  });
}

/** What a composition is made of, with everything nested inside it. */
export interface CompositionContents {
  /** The composition itself first, then those inside it. */
  compositions: string[];
  scenes: string[];
  /** Pictures, drawings, footage and sound, and the files of the fonts in use. */
  assets: string[];
  /** Token paths such as `color.accent` and `font.display`. */
  tokens: string[];
  /** On a layer of a composition, or on an object of a 3D scene. */
  texts: (
    | { compositionId: string; layerId: string; text: string }
    | { sceneId: string; objectId: string; text: string }
  )[];
}

/** Where-used information. Hidden layers count too: they are still part of the project. */
export function compositionContents(doc: RuneDocument, compositionId: string): CompositionContents {
  const compositions = new Set<string>();
  const scenes = new Set<string>();
  const assets = new Set<string>();
  const tokens = new Set<string>();
  const texts: CompositionContents["texts"] = [];
  const visitScene = (id: string) => {
    const scene = doc.scenes?.[id];
    if (!scene || scenes.has(id)) return;
    scenes.add(id);
    visitTokenRefs([scene.objects, scene.materials, scene.background], (ref) =>
      tokens.add(ref.token),
    );
    for (const asset of sceneAssets(scene)) assets.add(asset);
    for (const o of Object.values(scene.objects)) {
      if (o.type === "text") texts.push({ sceneId: id, objectId: o.id, text: o.text });
    }
    for (const comp of sceneCompositions(scene)) visit(comp);
  };
  const visit = (id: string) => {
    const comp = doc.compositions?.[id];
    if (!comp || compositions.has(id)) return;
    compositions.add(id);
    visitTokenRefs(comp.background, (ref) => tokens.add(ref.token));
    for (const layerId of comp.layerOrder) {
      const layer = comp.layers[layerId];
      if (!layer) continue;
      visitTokenRefs([layer.props, layer.effects], (ref) => tokens.add(ref.token));
      if ("assetId" in layer.props) assets.add(layer.props.assetId);
      for (const fx of layer.effects)
        if (fx.type === "look" && fx.params.lut) assets.add(fx.params.lut);
      if (layer.type === "particles" && layer.props.look.kind === "asset") {
        for (const asset of layer.props.look.assetIds) assets.add(asset);
      }
      if (layer.type === "text") texts.push({ compositionId: id, layerId, text: layer.props.text });
      if (layer.type === "captions" && layer.props.cues.length) {
        // Their letters decide which parts of a font are needed.
        const text = layer.props.cues.map((c) => c.text).join("\n");
        texts.push({ compositionId: id, layerId, text });
      }
      if (layer.type === "comp") visit(layer.props.compId);
      if (layer.type === "scene") visitScene(layer.props.sceneId);
    }
  };
  visit(compositionId);
  // Drawings bring their own colours, font tokens their files.
  for (const id of assets) {
    const asset = doc.assets[id];
    if (asset?.kind === "vector") visitTokenRefs(asset.nodes, (ref) => tokens.add(ref.token));
  }
  for (const token of tokens) {
    if (!token.startsWith("font.")) continue;
    const file = doc.dna.font[token.slice("font.".length)]?.assetId;
    if (file) assets.add(file);
  }
  return {
    compositions: [...compositions],
    scenes: [...scenes],
    assets: [...assets],
    tokens: [...tokens],
    texts,
  };
}
