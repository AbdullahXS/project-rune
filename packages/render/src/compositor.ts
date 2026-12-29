import type { Composition, Layer, LayerOf, RuneDocument, Vec2 } from "@rune/document";
import {
  type EmitterLayer,
  emitterAt,
  type Frame,
  type FrameLayer,
  type FrameTransition,
  familyOf,
  frameAt,
  invert,
  type Matrix,
  maxScale,
  multiply,
  type SceneFrame,
  sourceSpeed,
} from "@rune/motion";
import { blendIndex } from "./blend.ts";
import { contentBounds, piecePoints } from "./bounds.ts";
import type { EffectEnv } from "./effects/env.ts";
import { EFFECT_PASSES, effectReach, fillsFrame } from "./effects/index.ts";
import type { FluidRenderer } from "./fluid/fluid-renderer.ts";
import { hasScene, holdFootage } from "./footage/collect.ts";
import { type Box, grow, intersect, transformBox } from "./geometry.ts";
import { COPY, CROP } from "./gpu/glsl.ts";
import type { Gpu, Target } from "./gpu/gpu.ts";
import { ACCUMULATE, ACCUMULATE_OVER, ADJUSTMENT, BLEND, MATTE, RESOLVE } from "./gpu/passes.ts";
import { applyMasks, maskCoverage } from "./masks.ts";
import { sampleCount, shutterTimes } from "./motion-blur.ts";
import type {
  ParticleContent,
  ParticleRenderer,
  ParticleSource,
} from "./particles/particle-renderer.ts";
import { alike } from "./scene/plan.ts";
import type { SceneRenderer } from "./scene/scene-renderer.ts";
import type { AssetStore } from "./sources/assets.ts";
import { drawPart, drawParts } from "./sources/draw.ts";
import { type Sources, stepScale } from "./sources/sources.ts";
import type { TraceOptions } from "./trace/options.ts";
import { mixTransition } from "./transition.ts";
import type { LayerGuides } from "./types.ts";
import { steadyWiggle } from "./wiggle.ts";

/** Most moments of the shutter a 3D scene is evaluated at; its renders share them. */
const SCENE_MOMENTS = 128;

/** Content that is not made of pictures from `Sources`. */
const DRAWN_BY_THEMSELVES = new Set(["comp", "scene", "particles", "fluid"]);

const MATTE_MODES = { alpha: 0, "alpha-inverted": 1, luma: 2, "luma-inverted": 3 };

/** One composition being drawn at one moment. */
interface Stage {
  frame: Frame;
  comp: Composition;
  /** Buffer pixels per composition pixel, and the buffer size without margins. */
  scale: number;
  width: number;
  height: number;
  /** Most motion blur samples. */
  limit: number;
  /** Seconds the shutter is open. */
  shutter: number;
  /** Renders averaged into each 3D scene. */
  sceneSamples: number;
  /** Scenes follow light paths. Those shown on surfaces of others do not. */
  traced: TraceOptions | undefined;
  /** Milliseconds this frame may spend on catching up with a fluid. */
  patience: number;
  /** Help drawn over one scene layer while it is worked on. */
  guides: LayerGuides | undefined;
  /** Layers of the frame by id, mattes included. */
  middle?: Map<string, FrameLayer>;
  /** Layers of this composition at other moments, mattes included. */
  moments: Map<number, Map<string, FrameLayer>>;
  depth: number;
}

/** A nested composition or a scene already drawn, reused while it looks the same. */
interface Nested {
  key: string;
  target: Target;
}

const cornersOf = ({ x, y, width, height }: Box): Vec2[] => [
  [x, y],
  [x + width, y],
  [x, y + height],
  [x + width, y + height],
];

export class Compositor {
  private doc!: RuneDocument;

  private readonly gpu: Gpu;
  private readonly sources: Sources;
  private readonly assets: AssetStore;
  private readonly scenes: SceneRenderer;
  private readonly particles: ParticleRenderer;
  private readonly fluids: FluidRenderer;

  constructor(
    gpu: Gpu,
    sources: Sources,
    assets: AssetStore,
    scenes: SceneRenderer,
    particles: ParticleRenderer,
    fluids: FluidRenderer,
  ) {
    this.gpu = gpu;
    this.sources = sources;
    this.assets = assets;
    this.scenes = scenes;
    this.particles = particles;
    this.fluids = fluids;
  }

  /** Draws a frame into a new buffer of `width` x `height`; the caller releases it. */
  draw(
    doc: RuneDocument,
    frame: Frame,
    options: {
      scale: number;
      width: number;
      height: number;
      samples: number | undefined;
      sceneSamples: number;
      transparent: boolean;
      depth?: number;
      /** Seconds; a nested composition gets its parent's shutter in its own time. */
      shutter?: number;
      patience?: number;
      traced?: TraceOptions | undefined;
      guides?: LayerGuides | undefined;
    },
  ): Target {
    this.doc = doc;
    const { gpu } = this;
    const comp = doc.compositions?.[frame.compositionId] as Composition;
    const stage: Stage = {
      frame,
      comp,
      scale: options.scale,
      width: options.width,
      height: options.height,
      limit: options.samples ?? comp.motionBlur.samples,
      shutter: options.shutter ?? comp.motionBlur.shutter / 360 / comp.fps,
      sceneSamples: options.sceneSamples,
      traced: options.traced,
      patience: options.patience ?? Number.POSITIVE_INFINITY,
      guides: options.guides,
      moments: new Map(),
      depth: options.depth ?? 0,
    };
    let out = gpu.acquire(stage.width, stage.height);
    const [r, g, b, a] = frame.background;
    gpu.clear(out, options.transparent ? [0, 0, 0, 0] : [r * a, g * a, b * a, a]);
    for (const layer of frame.layers) out = this.composite(stage, out, layer);
    return out;
  }

  /** Puts one layer on the buffer and returns the buffer that now holds the result. */
  private composite(stage: Stage, below: Target, layer: FrameLayer): Target {
    if (layer.content.type === "adjustment") return this.adjustment(stage, below, layer);
    if (layer.opacity <= 0) return below;
    if (layer.content.type === "transition") {
      return this.transition(stage, below, layer, layer.content);
    }
    const { gpu } = this;
    const samples = this.samplesFor(stage, layer);
    const plain =
      layer.blend === "normal" &&
      !layer.masks.length &&
      !layer.effects.length &&
      !layer.matte &&
      samples < 2 &&
      !DRAWN_BY_THEMSELVES.has(layer.content.type);
    if (plain) {
      const matrix = this.matrixOf(stage, layer, this.whole(stage));
      const parts = this.sources.parts(this.doc, layer.content, {
        matrix,
        width: stage.width,
        height: stage.height,
      });
      // Fill and outline must fade together, not through each other.
      if (parts.length < 2 || layer.opacity >= 1) {
        drawParts(gpu, below, parts, matrix, layer.opacity);
        return below;
      }
    }
    const rect = this.placement(stage, layer, samples);
    if (!rect) return below;
    if (samples > 1 && !layer.effects.length && !layer.matte) {
      return this.blurred(stage, below, layer, samples, rect);
    }
    const surface = this.surface(stage, layer, rect, samples, below);
    const scissor = intersect(rect, this.whole(stage));
    if (scissor && layer.blend === "normal") {
      gpu.pass(
        COPY,
        { uTex: surface.target.texture, uOpacity: surface.opacity, uOffset: [-rect.x, -rect.y] },
        below,
        { blend: "over", scissor },
      );
    } else if (scissor) {
      // The shader reads what is below, so it needs a copy of it.
      const copy = gpu.acquire(stage.width, stage.height);
      gpu.pass(COPY, { uTex: below.texture, uOpacity: 1, uOffset: [0, 0] }, copy, { scissor });
      gpu.pass(
        BLEND,
        {
          uTex: surface.target.texture,
          uBackdrop: copy.texture,
          uMode: blendIndex(layer.blend),
          uOpacity: surface.opacity,
          uAt: [rect.x, rect.y],
        },
        below,
        { scissor },
      );
      gpu.release(copy);
    }
    gpu.release(surface.target);
    return below;
  }

  /** Two clips, each drawn on its own over nothing, mixed and put on the buffer as one layer. */
  private transition(
    stage: Stage,
    below: Target,
    layer: FrameLayer,
    content: FrameTransition,
  ): Target {
    const { gpu } = this;
    const side = (l: FrameLayer | null) => {
      const target = gpu.acquire(stage.width, stage.height);
      gpu.clear(target);
      return l ? this.composite(stage, target, l) : target;
    };
    const from = side(content.from);
    const to = side(content.to);
    const mixed = mixTransition(gpu, from, to, content);
    gpu.release(from);
    gpu.release(to);
    if (layer.blend === "normal") {
      gpu.pass(COPY, { uTex: mixed.texture, uOpacity: 1, uOffset: [0, 0] }, below, {
        blend: "over",
      });
      gpu.release(mixed);
      return below;
    }
    const out = gpu.acquire(stage.width, stage.height);
    gpu.pass(
      BLEND,
      {
        uTex: mixed.texture,
        uBackdrop: below.texture,
        uMode: blendIndex(layer.blend),
        uOpacity: 1,
        uAt: [0, 0],
      },
      out,
    );
    gpu.release(mixed);
    gpu.release(below);
    return out;
  }

  /** Motion blur of a layer on its own: every moment composited, then averaged as light. */
  private blurred(
    stage: Stage,
    below: Target,
    layer: FrameLayer,
    samples: number,
    rect: Box,
  ): Target {
    const { gpu } = this;
    const sum = gpu.acquire(rect.width, rect.height, "float");
    gpu.clear(sum);
    const nested: { held?: Nested } = {};
    for (const time of shutterTimes(stage.frame.time, stage.shutter, samples)) {
      const at = this.moment(stage, time).get(layer.id) ?? layer;
      const one = this.masked(stage, at, rect, nested, below);
      gpu.pass(
        ACCUMULATE_OVER,
        {
          uTex: one.texture,
          uBackdrop: below.texture,
          uMode: blendIndex(layer.blend),
          uOpacity: at.opacity,
          uWeight: 1 / samples,
          uAt: [rect.x, rect.y],
        },
        sum,
        { blend: "add" },
      );
      gpu.release(one);
    }
    if (nested.held) gpu.release(nested.held.target);
    // `rect` lies inside the frame here.
    gpu.pass(RESOLVE, { uTex: sum.texture, uAt: [rect.x, rect.y] }, below, { scissor: rect });
    gpu.release(sum);
    return below;
  }

  /** The content of a layer at one moment, cut to its masks. */
  private masked(
    stage: Stage,
    layer: FrameLayer,
    rect: Box,
    nested: { held?: Nested },
    below: Target | undefined,
  ): Target {
    const target = this.gpu.acquire(rect.width, rect.height);
    this.gpu.clear(target);
    const matrix = this.matrixOf(stage, layer, rect);
    this.content(stage, target, layer, matrix, nested, below);
    return applyMasks(this.gpu, this.sources, target, layer.masks, matrix);
  }

  private adjustment(stage: Stage, below: Target, layer: FrameLayer): Target {
    const { gpu } = this;
    if (layer.opacity <= 0 || !layer.effects.length) return below;
    const whole = this.whole(stage);
    let processed = gpu.acquire(stage.width, stage.height);
    gpu.pass(COPY, { uTex: below.texture, uOpacity: 1, uOffset: [0, 0] }, processed);
    processed = this.effects(stage, processed, layer, whole, below);
    // What the masks leave of it at one moment.
    const matte = layer.matte && this.matteSource(stage, layer.matte.layer, whole, below);
    const at = (moment: FrameLayer): Target => {
      let cover: Target;
      if (moment.masks.length) {
        const matrix = this.matrixOf(stage, moment, whole);
        cover = maskCoverage(gpu, this.sources, moment.masks, matrix, stage.width, stage.height);
      } else {
        cover = gpu.acquire(stage.width, stage.height);
        gpu.clear(cover, [1, 1, 1, 1]);
      }
      if (matte && layer.matte) cover = this.matted(cover, matte, layer.matte.mode);
      const out = gpu.acquire(stage.width, stage.height);
      gpu.pass(
        ADJUSTMENT,
        {
          uTex: processed.texture,
          uBackdrop: below.texture,
          uCover: cover.texture,
          uMode: blendIndex(layer.blend),
          uOpacity: moment.opacity,
        },
        out,
      );
      gpu.release(cover);
      return out;
    };
    const samples = this.samplesFor(stage, layer);
    let out: Target;
    if (samples < 2) out = at(layer);
    else {
      const sum = gpu.acquire(stage.width, stage.height, "float");
      gpu.clear(sum);
      for (const time of shutterTimes(stage.frame.time, stage.shutter, samples)) {
        const one = at(this.moment(stage, time).get(layer.id) ?? layer);
        gpu.pass(ACCUMULATE, { uTex: one.texture, uWeight: 1 / samples }, sum, { blend: "add" });
        gpu.release(one);
      }
      out = gpu.acquire(stage.width, stage.height);
      gpu.pass(RESOLVE, { uTex: sum.texture, uAt: [0, 0] }, out);
      gpu.release(sum);
    }
    if (matte) gpu.release(matte.target);
    gpu.release(processed);
    gpu.release(below);
    return out;
  }

  /**
   * A layer on its own in a buffer covering `rect` of the frame: content, masks, effects, matte.
   * With motion blur the opacity is already in the samples.
   */
  private surface(
    stage: Stage,
    layer: FrameLayer,
    rect: Box,
    samples: number,
    below?: Target,
  ): { target: Target; opacity: number } {
    const { gpu } = this;
    const nested: { held?: Nested } = {};
    let target: Target;
    let opacity = layer.opacity;
    if (samples < 2) target = this.masked(stage, layer, rect, nested, below);
    else {
      const sum = gpu.acquire(rect.width, rect.height, "float");
      gpu.clear(sum);
      for (const time of shutterTimes(stage.frame.time, stage.shutter, samples)) {
        // A layer cut in or out inside the shutter keeps its frame state, so cuts stay sharp.
        const at = this.moment(stage, time).get(layer.id) ?? layer;
        const one = this.masked(stage, at, rect, nested, below);
        gpu.pass(ACCUMULATE, { uTex: one.texture, uWeight: at.opacity / samples }, sum, {
          blend: "add",
        });
        gpu.release(one);
      }
      target = gpu.acquire(rect.width, rect.height);
      gpu.pass(RESOLVE, { uTex: sum.texture, uAt: [0, 0] }, target);
      gpu.release(sum);
      opacity = 1;
    }
    if (nested.held) gpu.release(nested.held.target);
    target = this.effects(stage, target, layer, rect, below);
    if (layer.matte) {
      const source = this.matteSource(stage, layer.matte.layer, rect, below);
      target = this.matted(target, source, layer.matte.mode);
      gpu.release(source.target);
    }
    return { target, opacity };
  }

  /** The layer that shapes another. Glass in it shows what lies below the one it shapes. */
  private matteSource(stage: Stage, source: FrameLayer, rect: Box, below: Target | undefined) {
    return this.surface(stage, source, rect, this.samplesFor(stage, source), below);
  }

  /** `target` cut to what the matte shows. */
  private matted(
    target: Target,
    source: { target: Target; opacity: number },
    mode: NonNullable<FrameLayer["matte"]>["mode"],
  ): Target {
    const { gpu } = this;
    const out = gpu.acquire(target.width, target.height);
    gpu.pass(
      MATTE,
      {
        uTex: target.texture,
        uMatte: source.target.texture,
        uMode: MATTE_MODES[mode],
        uOpacity: source.opacity,
      },
      out,
    );
    gpu.release(target);
    return out;
  }

  private effects(
    stage: Stage,
    input: Target,
    layer: FrameLayer,
    rect: Box,
    below?: Target,
  ): Target {
    if (!layer.effects.length) return input;
    const whole = this.whole(stage);
    const own =
      layer.content.type === "adjustment"
        ? whole
        : transformBox(this.matrixOf(stage, layer, whole), this.bounds(layer));
    const env: EffectEnv = {
      gpu: this.gpu,
      scale: stage.scale,
      origin: [-rect.x, -rect.y],
      width: stage.frame.width,
      height: stage.frame.height,
      time: stage.frame.time,
      fps: stage.comp.fps,
      box: [own.x - rect.x, own.y - rect.y, own.width, own.height],
      look: (assetId) => this.assets.look(this.doc, assetId),
      ...(below && {
        backdrop: () => {
          const copy = this.gpu.acquire(rect.width, rect.height);
          this.gpu.pass(CROP, { uTex: below.texture, uOffset: [rect.x, rect.y] }, copy);
          return copy;
        },
      }),
    };
    let target = input;
    for (const effect of layer.effects) {
      target = EFFECT_PASSES[effect.type](env, target, effect.params);
    }
    return target;
  }

  private content(
    stage: Stage,
    out: Target,
    layer: FrameLayer,
    matrix: Matrix,
    nested: { held?: Nested },
    below: Target | undefined,
  ) {
    const { content } = layer;
    if (content.type === "scene") {
      this.scene(stage, out, layer, matrix, nested, below);
      return;
    }
    if (content.type === "particles") {
      this.particles.draw(this.doc, out, content, matrix, this.emitter(stage, content));
      return;
    }
    if (content.type === "fluid") {
      this.fluid(stage, out, layer.id, content, matrix);
      return;
    }
    if (content.type !== "comp") {
      const parts = this.sources.parts(this.doc, content, {
        matrix,
        width: out.width,
        height: out.height,
      });
      drawParts(this.gpu, out, parts, matrix, 1);
      return;
    }
    const inner = content.frame;
    const zoom = maxScale(matrix);
    if (!(zoom > 1e-5)) return;
    const max = this.gpu.limits.maxSize;
    const scale = Math.min(stepScale(zoom), max / inner.width, max / inner.height);
    const width = Math.max(1, Math.round(inner.width * scale));
    const height = Math.max(1, Math.round(inner.height * scale));
    const tick = Math.floor(inner.time * stage.comp.fps + 1e-4);
    const key = `${width}x${height}:${tick}:${JSON.stringify(inner.layers)}`;
    if (nested.held?.key !== key) {
      if (nested.held) this.gpu.release(nested.held.target);
      const target = this.draw(this.doc, inner, {
        scale,
        width,
        height,
        samples: stage.limit,
        sceneSamples: stage.sceneSamples,
        traced: stage.traced,
        transparent: true,
        depth: stage.depth + 1,
        shutter: stage.shutter * this.speed(stage, layer.id),
        patience: stage.patience,
      });
      nested.held = { key, target };
    }
    const rect = {
      x: -inner.width / 2,
      y: -inner.height / 2,
      width: inner.width,
      height: inner.height,
    };
    const part = { texture: nested.held.target.texture, rect, paint: { type: "own" as const } };
    drawPart(this.gpu, out, part, matrix, 1, true);
  }

  private fluid(
    stage: Stage,
    out: Target,
    layerId: string,
    content: Extract<FrameLayer["content"], { type: "fluid" }>,
    matrix: Matrix,
  ) {
    const { comp } = stage;
    const layer = comp.layers[layerId] as LayerOf<"fluid">;
    const { width: w, height: h } = content.field;
    this.fluids.draw(out, {
      doc: this.doc,
      comp,
      layer,
      content,
      matrix,
      patience: stage.patience,
      source: (id, time, width, height) => {
        const from = emitterAt(this.doc, comp, layer as Layer, id, time, stage.depth);
        const scale = width / w;
        const place: Matrix = [scale, 0, 0, height / h, width / 2, height / 2];
        // What a flow is made of must be the same in every render: the step's own time, no
        // limit of patience and one quality for scenes.
        const then = {
          ...stage,
          patience: Number.POSITIVE_INFINITY,
          sceneSamples: 4,
          traced: undefined,
        };
        // Effects and masks of the source are measured in the pixels of the flow's layer.
        return from && this.alone(then, from, place, width, height, { time, scale });
      },
    });
  }

  /** The layer particles come from, as the particle renderer needs it. */
  private emitter(stage: Stage, content: ParticleContent): ParticleSource | null {
    const { from } = content;
    if (!from) return null;
    const zoom = maxScale(from.layer.matrix);
    const own = maxScale(from.matrix);
    const back = invert(from.layer.matrix);
    if (!(zoom > 1e-5 && own > 1e-5) || !back) return null;
    const { width, height } = stage.frame;
    // Its box in its own pixels, grown by what its effects add.
    const still = { ...from.layer, matrix: [1, 0, 0, 1, 0, 0] as Matrix };
    const reach = effectReach(from.layer.effects, width, height) / zoom;
    const there = grow(this.extent({ ...stage, scale: 1 }, still), reach + 1);
    // No further than half a frame beyond the frame: particles from there seldom come into view.
    const view = grow({ x: 0, y: 0, width, height }, Math.max(width, height) / 2);
    const box = intersect(
      transformBox(from.matrix, there),
      transformBox(multiply(from.matrix, back), view),
    );
    if (!box) return null;
    const pixel = zoom / own;
    return {
      box,
      pixel,
      // As it looks when the particles begin, whichever frame asks first, and the same in every
      // render: no limit of patience and one quality for scenes.
      draw: (place, w, h) => {
        const then = {
          ...stage,
          patience: Number.POSITIVE_INFINITY,
          sceneSamples: 4,
          traced: undefined,
        };
        const at = { time: content.field.begin, scale: maxScale(place) / pixel };
        return this.alone(then, from, place, w, h, at);
      },
    };
  }

  /** A layer that gives something off to another, by itself: `place` leads from there to the buffer. */
  private alone(
    stage: Stage,
    from: EmitterLayer,
    place: Matrix,
    width: number,
    height: number,
    at: { time: number; scale: number } = { time: stage.frame.time, scale: 1 },
  ): Target {
    const { gpu } = this;
    const moved = multiply(place, from.matrix);
    const back = invert(from.layer.matrix);
    // Effects measure in composition pixels times `scale`; the matrices carry the rest of the way.
    const to: Matrix = [1 / at.scale, 0, 0, 1 / at.scale, 0, 0];
    const lead = multiply(to, back ? multiply(moved, back) : moved);
    // A matte keeps its place against the layer it shapes.
    const shift = (l: FrameLayer): FrameLayer => ({
      ...l,
      motionBlur: false,
      ...(l.matte && { matte: { ...l.matte, layer: shift(l.matte.layer) } }),
      matrix: back ? multiply(lead, l.matrix) : multiply(to, moved),
    });
    const layer = shift(from.layer);
    const own: Stage = {
      ...stage,
      frame: {
        ...stage.frame,
        time: at.time,
        width: width / at.scale,
        height: height / at.scale,
        layers: [layer],
      },
      scale: at.scale,
      width,
      height,
      limit: 1,
      moments: new Map(),
    };
    delete own.middle;
    const { target, opacity } = this.surface(own, layer, { x: 0, y: 0, width, height }, 1);
    if (opacity >= 1) return target;
    const faded = gpu.acquire(width, height);
    gpu.pass(COPY, { uTex: target.texture, uOpacity: opacity, uOffset: [0, 0] }, faded);
    gpu.release(target);
    return faded;
  }

  /**
   * A scene layer. Motion inside the scene (objects, camera, lights) is blurred by the scene's own
   * renders, spread over the shutter; so the picture is made once per frame, from the layer as it
   * is at the middle. A moving layer then blurs that picture here like any other. The two blurs are
   * applied one after the other rather than jointly, which the eye cannot tell apart.
   */
  private scene(
    stage: Stage,
    out: Target,
    layer: FrameLayer,
    matrix: Matrix,
    nested: { held?: Nested },
    below: Target | undefined,
  ) {
    stage.middle ??= byId(stage.frame.layers);
    const middle = stage.middle.get(layer.id) ?? layer;
    const { scene: view } = middle.content as { scene: SceneFrame };
    const full = this.matrixOf(stage, middle, this.whole(stage));
    const max = this.gpu.limits.maxSize;
    const zoom = Math.min(maxScale(full), max / view.width, max / view.height);
    if (!(zoom > 1e-5)) return;
    const width = Math.max(1, Math.round(view.width * zoom));
    const height = Math.max(1, Math.round(view.height * zoom));
    const key = `${width}x${height}`;
    if (nested.held?.key !== key) {
      if (nested.held) this.gpu.release(nested.held.target);
      const target = this.gpu.acquire(width, height);
      const toView = invert(full);
      this.scenes.render(
        this.doc,
        {
          frame: view,
          moments: this.sceneMoments(stage, middle, view),
          width,
          height,
          samples: stage.sceneSamples,
          ...(stage.traced && { traced: stage.traced }),
          ...(stage.guides?.layerId === layer.id && { guides: stage.guides }),
          backdrop:
            below && toView && (view.background?.[3] ?? 0) < 1
              ? () => {
                  const seen = this.gpu.acquire(width, height);
                  this.gpu.clear(seen);
                  const rect = { x: 0, y: 0, width: below.width, height: below.height };
                  const part = { texture: below.texture, rect, paint: { type: "own" as const } };
                  const place = multiply(
                    [width / view.width, 0, 0, height / view.height, width / 2, height / 2],
                    toView,
                  );
                  drawPart(this.gpu, seen, part, place, 1);
                  return seen;
                }
              : null,
          pictures: {
            draw: (frame, w, h, scale) =>
              this.draw(this.doc, frame, {
                scale,
                width: w,
                height: h,
                samples: 1,
                sceneSamples: stage.sceneSamples,
                transparent: false,
                depth: stage.depth + 1,
                patience: stage.patience,
              }),
            loaded: ({ layers }) =>
              [
                this.assets.version,
                this.sources.arrived(layers),
                hasScene(layers) ? this.scenes.loads : "",
              ].join("/"),
            unfinished: () => this.fluids.behind,
          },
        },
        target,
      );
      nested.held = { key, target };
    }
    const rect = {
      x: -view.width / 2,
      y: -view.height / 2,
      width: view.width,
      height: view.height,
    };
    const part = { texture: nested.held.target.texture, rect, paint: { type: "own" as const } };
    drawPart(this.gpu, out, part, matrix, 1, true);
  }

  private sceneMoments(stage: Stage, layer: FrameLayer, view: SceneFrame): SceneFrame[] {
    const count = Math.min(stage.limit, stage.sceneSamples, SCENE_MOMENTS);
    if (!layer.motionBlur || count < 2) return [view];
    const at = (time: number) => {
      const content = this.moment(stage, time).get(layer.id)?.content;
      return content?.type === "scene" ? content.scene : view;
    };
    const times = shutterTimes(stage.frame.time, stage.shutter, count);
    const ends = [times[0] as number, times[times.length - 1] as number];
    if (ends.every((t) => alike(at(t), view))) return [view];
    return times.map(at);
  }

  private matrixOf(stage: Stage, layer: FrameLayer, rect: Box): Matrix {
    return multiply([stage.scale, 0, 0, stage.scale, -rect.x, -rect.y], layer.matrix);
  }

  private moment(stage: Stage, time: number): Map<string, FrameLayer> {
    let layers = stage.moments.get(time);
    if (!layers) {
      layers = new Map();
      const middle = byId(stage.frame.layers);
      for (const top of frameAt(this.doc, stage.comp, time, stage.depth).layers) {
        for (const sampled of familyOf(top)) {
          const now = middle.get(sampled.id);
          layers.set(sampled.id, steadyWiggle(now, holdFootage(now, sampled), stage.scale));
        }
      }
      stage.moments.set(time, layers);
    }
    return layers;
  }

  private family({ content }: FrameLayer): string | undefined {
    if (content.type !== "text") return undefined;
    return this.assets.face(this.doc, content.font, content.weight, content.italic)?.family;
  }

  private bounds(layer: FrameLayer): Box {
    return contentBounds(layer.content, this.doc, this.family(layer));
  }

  private samplesFor(stage: Stage, layer: FrameLayer): number {
    if (!layer.motionBlur || stage.limit < 2) return 1;
    const probes: Vec2[][] = [];
    const looks: string[] = [];
    // Particles have no corners of their own: one point moves as fast as the fastest of them.
    const { content: now } = layer;
    const speed =
      now.type === "particles" ? this.particles.speed(this.doc, now, this.emitter(stage, now)) : 0;
    for (const k of [-0.5, -0.25, 0, 0.25, 0.5]) {
      const at = this.moment(stage, stage.frame.time + k * stage.shutter).get(layer.id);
      if (!at) continue;
      const particles = at.content.type === "particles";
      const m = this.matrixOf(stage, at, this.whole(stage));
      const corners: Vec2[] = [
        // An adjustment is seen by its masks alone; without them its place changes nothing.
        ...(at.content.type === "adjustment"
          ? at.masks.flatMap((mask) => mask.path.points.map(({ p }): Vec2 => [p[0], p[1]]))
          : cornersOf(
              particles
                ? { x: 0, y: 0, width: stage.frame.width, height: stage.frame.height }
                : this.bounds(at),
            )),
        ...piecePoints(at.content, this.family(at) ?? "sans-serif"),
        ...(particles ? [[k * stage.shutter * speed, 0] as Vec2] : []),
      ];
      probes.push(
        corners.map(([x, y]): Vec2 => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]),
      );
      // A scene blurs what moves inside it by itself, and smoke has no sharp edges to blur.
      const { type } = at.content;
      const content = DRAWN_BY_THEMSELVES.has(type) ? "" : JSON.stringify(at.content);
      looks.push(`${content}${at.opacity.toFixed(2)}${JSON.stringify(at.masks)}`);
    }
    return sampleCount(probes, stage.limit, new Set(looks).size > 1);
  }

  private speed(stage: Stage, layerId: string): number {
    const layer = stage.comp.layers[layerId];
    return layer?.type === "comp" ? Math.abs(sourceSpeed(layer, stage.frame.time)) : 1;
  }

  private whole(stage: Stage): Box {
    return { x: 0, y: 0, width: stage.width, height: stage.height };
  }

  /** A box holding all a layer can paint at one moment, in frame pixels. */
  private extent(stage: Stage, layer: FrameLayer): Box {
    const { content } = layer;
    // Particles fly wherever they like; the frame and the reach of the effects cut them.
    if (content.type === "particles") return { x: -1e7, y: -1e7, width: 2e7, height: 2e7 };
    let spill = 1;
    // Glyphs reach past their layout box, and sharp stroke corners past the outline.
    if (content.type === "text") {
      spill =
        content.size * 0.5 + content.paint.strokeWidth * 2 + (content.plate?.padding ?? 0) * 2;
    } else if (content.type === "shape") {
      // Copies can be larger than the shape, and their outlines with them.
      const zoom = Math.max(1, ...(content.copies ?? []).map((c) => maxScale(c.matrix)));
      spill = content.paint.strokeWidth * 5 * zoom + 1;
    }
    const box = grow(this.bounds(layer), spill);
    return transformBox(this.matrixOf(stage, layer, this.whole(stage)), box);
  }

  /**
   * The part of the frame a layer's buffer must cover: where it is while the shutter is open, plus
   * how far its effects reach. Snapped to a coarse grid, so buffers are reused from frame to frame
   * and blur pyramids do not shimmer as a layer moves. Undefined when nothing can be seen.
   */
  private placement(stage: Stage, layer: FrameLayer, samples: number): Box | undefined {
    const own = [layer, ...(layer.matte ? [layer.matte.layer] : [])];
    let reach = 0;
    for (const l of own) {
      let far = effectReach(l.effects, stage.frame.width, stage.frame.height);
      for (const mask of l.masks) far = Math.max(far, mask.feather);
      reach = Math.max(reach, far);
    }
    reach = Math.ceil(reach * stage.scale);
    const boxes: Box[] = [];
    const steps = samples > 1 ? 16 : 0;
    for (let i = 0; i <= steps; i++) {
      const time = stage.frame.time + (steps ? i / steps - 0.5 : 0) * stage.shutter;
      const at = steps ? (this.moment(stage, time).get(layer.id) ?? layer) : layer;
      boxes.push(this.extent(stage, at));
    }
    const x0 = Math.min(...boxes.map((b) => b.x));
    const y0 = Math.min(...boxes.map((b) => b.y));
    const x1 = Math.max(...boxes.map((b) => b.x + b.width));
    const y1 = Math.max(...boxes.map((b) => b.y + b.height));
    // Spare room for curved movement between the moments looked at.
    const spare = steps ? Math.max(x1 - x0, y1 - y0) * 0.04 + 2 : 2;
    const moved = grow({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, reach + spare);
    const cut = intersect(moved, grow(this.whole(stage), reach));
    if (!cut || !intersect(cut, grow(this.whole(stage), reach))) return undefined;
    const grid = 128;
    let x = Math.floor(cut.x / grid) * grid;
    let y = Math.floor(cut.y / grid) * grid;
    let right = Math.ceil((cut.x + cut.width) / grid) * grid;
    let bottom = Math.ceil((cut.y + cut.height) / grid) * grid;
    // Without effects nothing outside the frame matters.
    if (reach === 0) {
      x = Math.max(0, x);
      y = Math.max(0, y);
      right = Math.min(stage.width, right);
      bottom = Math.min(stage.height, bottom);
    }
    if (own.some((l) => fillsFrame(l.effects))) {
      x = Math.min(x, 0);
      y = Math.min(y, 0);
      right = Math.max(right, Math.ceil(stage.width / grid) * grid);
      bottom = Math.max(bottom, Math.ceil(stage.height / grid) * grid);
    }
    const max = this.gpu.limits.maxSize;
    const width = Math.min(max, right - x);
    const height = Math.min(max, bottom - y);
    return width > 0 && height > 0 ? { x, y, width, height } : undefined;
  }
}

/** Every layer of a frame by id, mattes and the clips of transitions included. */
function byId(layers: readonly FrameLayer[]): Map<string, FrameLayer> {
  const out = new Map<string, FrameLayer>();
  for (const layer of layers) for (const l of familyOf(layer)) out.set(l.id, l);
  return out;
}
