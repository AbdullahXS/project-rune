import type { Composition, RuneDocument, Vec2 } from "@rune/document";
import {
  type Frame,
  type FrameLayer,
  frameAt,
  invert,
  type Matrix,
  maxScale,
  multiply,
  type SceneFrame,
} from "@rune/motion";
import { blendIndex } from "./blend.ts";
import { contentBounds, piecePoints } from "./bounds.ts";
import type { EffectEnv } from "./effects/env.ts";
import { EFFECT_PASSES, effectReach, fillsFrame } from "./effects/index.ts";
import { holdFootage } from "./footage/collect.ts";
import { type Box, grow, intersect, transformBox } from "./geometry.ts";
import { COPY, CROP } from "./gpu/glsl.ts";
import type { Gpu, Target } from "./gpu/gpu.ts";
import { ACCUMULATE, ACCUMULATE_OVER, ADJUSTMENT, BLEND, MATTE, RESOLVE } from "./gpu/passes.ts";
import { applyMasks, maskCoverage } from "./masks.ts";
import { sampleCount, shutterTimes } from "./motion-blur.ts";
import { alike } from "./scene/plan.ts";
import type { SceneRenderer } from "./scene/scene-renderer.ts";
import type { AssetStore } from "./sources/assets.ts";
import { drawPart, drawParts } from "./sources/draw.ts";
import { type Sources, stepScale } from "./sources/sources.ts";
import { steadyWiggle } from "./wiggle.ts";

/** Most moments of the shutter a 3D scene is evaluated at; its renders share them. */
const SCENE_MOMENTS = 128;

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

export class Compositor {
  private doc!: RuneDocument;

  private readonly gpu: Gpu;
  private readonly sources: Sources;
  private readonly assets: AssetStore;
  private readonly scenes: SceneRenderer;

  constructor(gpu: Gpu, sources: Sources, assets: AssetStore, scenes: SceneRenderer) {
    this.gpu = gpu;
    this.sources = sources;
    this.assets = assets;
    this.scenes = scenes;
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
    const { gpu } = this;
    const samples = this.samplesFor(stage, layer);
    const plain =
      layer.blend === "normal" &&
      !layer.masks.length &&
      !layer.effects.length &&
      !layer.matte &&
      samples < 2 &&
      layer.content.type !== "comp" &&
      layer.content.type !== "scene";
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
    let cover: Target;
    if (layer.masks.length) {
      const matrix = this.matrixOf(stage, layer, whole);
      cover = maskCoverage(gpu, this.sources, layer.masks, matrix, stage.width, stage.height);
    } else {
      cover = gpu.acquire(stage.width, stage.height);
      gpu.clear(cover, [1, 1, 1, 1]);
    }
    if (layer.matte) cover = this.matte(stage, cover, layer, whole);
    const out = gpu.acquire(stage.width, stage.height);
    gpu.pass(
      ADJUSTMENT,
      {
        uTex: processed.texture,
        uBackdrop: below.texture,
        uCover: cover.texture,
        uMode: blendIndex(layer.blend),
        uOpacity: layer.opacity,
      },
      out,
    );
    gpu.release(processed);
    gpu.release(cover);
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
    if (layer.matte) target = this.matte(stage, target, layer, rect);
    return { target, opacity };
  }

  private matte(stage: Stage, target: Target, layer: FrameLayer, rect: Box): Target {
    const { gpu } = this;
    const matte = layer.matte as NonNullable<FrameLayer["matte"]>;
    const source = this.surface(stage, matte.layer, rect, this.samplesFor(stage, matte.layer));
    const out = gpu.acquire(target.width, target.height);
    gpu.pass(
      MATTE,
      {
        uTex: target.texture,
        uMatte: source.target.texture,
        uMode: MATTE_MODES[matte.mode],
        uOpacity: source.opacity,
      },
      out,
    );
    gpu.release(source.target);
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
        transparent: true,
        depth: stage.depth + 1,
        shutter: stage.shutter * this.speed(stage, layer.id),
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
          draw: (frame, w, h, scale) =>
            this.draw(this.doc, frame, {
              scale,
              width: w,
              height: h,
              samples: 1,
              sceneSamples: stage.sceneSamples,
              transparent: false,
              depth: stage.depth + 1,
            }),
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
      const middle = new Map(stage.frame.layers.map((l) => [l.id, l]));
      for (const sampled of frameAt(this.doc, stage.comp, time, stage.depth).layers) {
        const now = middle.get(sampled.id);
        const l = steadyWiggle(now, holdFootage(now, sampled), stage.scale);
        layers.set(l.id, l);
        for (let m = l.matte; m; m = m.layer.matte) layers.set(m.layer.id, m.layer);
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
    for (const k of [-0.5, -0.25, 0, 0.25, 0.5]) {
      const at = this.moment(stage, stage.frame.time + k * stage.shutter).get(layer.id);
      if (!at) continue;
      const box = this.bounds(at);
      const m = this.matrixOf(stage, at, this.whole(stage));
      const corners: Vec2[] = [
        [box.x, box.y],
        [box.x + box.width, box.y],
        [box.x, box.y + box.height],
        [box.x + box.width, box.y + box.height],
        ...piecePoints(at.content, this.family(at) ?? "sans-serif"),
      ];
      probes.push(
        corners.map(([x, y]): Vec2 => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]),
      );
      // A scene blurs what moves inside it by itself.
      const { type } = at.content;
      const content = type === "comp" || type === "scene" ? "" : JSON.stringify(at.content);
      looks.push(`${content}${at.opacity.toFixed(2)}${JSON.stringify(at.masks)}`);
    }
    return sampleCount(probes, stage.limit, new Set(looks).size > 1);
  }

  private speed(stage: Stage, layerId: string): number {
    const layer = stage.comp.layers[layerId];
    return layer?.type === "comp" ? layer.props.speed : 1;
  }

  private whole(stage: Stage): Box {
    return { x: 0, y: 0, width: stage.width, height: stage.height };
  }

  /** A box holding all a layer can paint at one moment, in frame pixels. */
  private extent(stage: Stage, layer: FrameLayer): Box {
    const { content } = layer;
    let spill = 1;
    // Glyphs reach past their layout box, and sharp stroke corners past the outline.
    if (content.type === "text") spill = content.size * 0.5 + content.paint.strokeWidth * 2;
    else if (content.type === "shape") {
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

/** Every layer of a frame by id, the mattes that shape them included. */
function byId(layers: readonly FrameLayer[]): Map<string, FrameLayer> {
  const out = new Map<string, FrameLayer>();
  for (const layer of layers) {
    for (let l: FrameLayer | undefined = layer; l; l = l.matte?.layer) out.set(l.id, l);
  }
  return out;
}
