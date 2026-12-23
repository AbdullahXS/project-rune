import type { ParticlesProps, RuneDocument } from "@rune/document";
import {
  type EmitterPoints,
  type FrameContent,
  type Matrix,
  maxScale,
  PARTICLE_STRIDE,
  type ParticleBatch,
  particlesAt,
} from "@rune/motion";
import type { Box } from "../geometry.ts";
import type { Gpu, Instances, Target } from "../gpu/gpu.ts";
import type { Sources } from "../sources/sources.ts";
import { Atlases } from "./atlas.ts";
import { emitterPoints } from "./points.ts";
import * as shaders from "./shaders.ts";
import { topSpeed } from "./speed.ts";

export type ParticleContent = Extract<FrameContent, { type: "particles" }>;

/**
 * Draws the layer particles come from, alone, `place` taking pixels of the particle layer to those
 * of the buffer. The caller releases it. Premultiplied, display-encoded, like every buffer.
 */
export type DrawSource = (place: Matrix, width: number, height: number) => Target;

export interface ParticleSource {
  /** Where the source can be, in pixels of the particle layer. */
  box: Box;
  /** Composition pixels per pixel of the particle layer. */
  pixel: number;
  draw: DrawSource;
}

/**
 * Pixels of the picture a source is read from, at most: its own size in the composition unless that
 * is very large. Never the output's, so a preview and an export have the same points.
 */
const LONGEST = 2048;
const AREA = 1_500_000;
const POINT_BUDGET = 16 * 1024 * 1024;

export class ParticleRenderer {
  readonly gpu: Gpu;
  readonly sources: Sources;
  private readonly atlases: Atlases;
  /** By what the source looks like, the least recently used first. */
  private readonly points = new Map<string, EmitterPoints>();
  private pointBytes = 0;
  private readonly documents = new WeakMap<object, number>();
  private documentCount = 0;

  constructor(gpu: Gpu, sources: Sources) {
    this.gpu = gpu;
    this.sources = sources;
    this.atlases = new Atlases(gpu, sources.assets);
  }

  /** Graphics memory held between frames, in bytes. */
  get bytes(): number {
    return this.atlases.bytes;
  }

  /** Layer pixels per second of the fastest particle, for motion blur. */
  speed(doc: RuneDocument, content: ParticleContent, source: ParticleSource | null): number {
    return topSpeed(content.field, this.emitter(doc, content, source));
  }

  /** Puts the particles on `out`; `matrix` takes layer pixels to its pixels. */
  draw(
    doc: RuneDocument,
    out: Target,
    content: ParticleContent,
    matrix: Matrix,
    source: ParticleSource | null,
  ): void {
    const [a, b, c, d] = matrix;
    const det = Math.abs(a * d - b * c);
    if (!(det > 1e-10)) return;
    const batch = particlesAt(content.field, this.emitter(doc, content, source));
    if (batch.count === 0) return;
    const { props } = content.field;
    const { look } = props;
    const uniforms = {
      uLinear: [a, b, c, d],
      uOffset: [matrix[4], matrix[5]],
      uPixel: 1 / Math.sqrt(det),
    };
    const particles = instances(batch);
    const { gpu } = this;
    if (look.kind === "liquid") {
      const largest = largestOf(props) / 2;
      this.liquid(out, particles, { ...uniforms, uLargest: largest }, look.merge);
      return;
    }
    // Added light is gathered on its own first: sums above 1 are no colour a layer can hold.
    const add = props.overlap === "add";
    const onto = add ? gpu.acquire(out.width, out.height) : out;
    if (add) gpu.clear(onto);
    const blend = add ? "light" : "over";
    const draw = (vertex: string, fragment: string, own: Record<string, number | Float32Array>) =>
      gpu.instanced(vertex, fragment, { ...uniforms, ...own }, particles, onto, blend);
    if (look.kind === "circle") {
      draw(shaders.CIRCLE_VERTEX, shaders.CIRCLE_FRAGMENT, { uSoftness: look.softness });
    } else if (look.kind === "square") {
      draw(shaders.SQUARE_VERTEX, shaders.SQUARE_FRAGMENT, {});
    } else if (look.kind === "streak") {
      draw(shaders.STREAK_VERTEX, shaders.STREAK_FRAGMENT, {});
    } else {
      // By what can ever be, not by who is alive, so the pictures do not change over time.
      const need = largestOf(props) * maxScale(matrix);
      const atlas = this.atlases.get(doc, look.assetIds, need);
      if (atlas) {
        gpu.instanced(
          shaders.ASSET_VERTEX,
          shaders.ASSET_FRAGMENT,
          { ...uniforms, uAspect: atlas.aspect, uCells: atlas.cells, uTex: atlas.texture },
          particles,
          onto,
          blend,
        );
      }
    }
    if (add) {
      gpu.pass(shaders.LIGHT, { uTex: onto.texture }, out, { blend: "over" });
      gpu.release(onto);
    }
  }

  private liquid(
    out: Target,
    particles: Instances,
    uniforms: Record<string, number | number[]>,
    merge: number,
  ) {
    const { gpu } = this;
    const reach = 1.3 + 1.7 * merge;
    const gather = (fragment: string) => {
      const field = gpu.acquire(out.width, out.height, "float");
      gpu.clear(field);
      const own = { ...uniforms, uReach: reach };
      gpu.instanced(shaders.DROP_VERTEX, fragment, own, particles, field, "add");
      return field;
    };
    const color = gather(shaders.DROP_COLOR);
    const opacity = gather(shaders.DROP_OPACITY);
    gpu.pass(
      shaders.LIQUID,
      {
        uColor: color.texture,
        uOpacity: opacity.texture,
        uSurface: (1 - 1 / reach ** 2) ** 3,
      },
      out,
      { blend: "over" },
    );
    gpu.release(color);
    gpu.release(opacity);
  }

  /** The points particles leave from, when they come from another layer. */
  private emitter(
    doc: RuneDocument,
    content: ParticleContent,
    source: ParticleSource | null,
  ): EmitterPoints | undefined {
    const { shape } = content.field.props.emitter;
    const { from } = content;
    if (shape.kind !== "layer" || !from || !source) return undefined;
    const { box, pixel } = source;
    const direction = shape.sweep?.direction ?? 0;
    // Everything the picture of the source depends on. Its frame holds all it looks like.
    const look = JSON.stringify([from.layer, from.matrix]);
    const key = [
      shape.from,
      direction,
      box.x,
      box.y,
      box.width,
      box.height,
      pixel,
      this.sources.assets.version,
      this.identity(doc.assets),
      this.identity(doc.dna),
      look,
    ].join("|");
    let points = this.points.get(key);
    if (points) this.points.delete(key);
    else {
      points = this.read(source, shape.from, direction);
      this.pointBytes += weigh(points);
    }
    // Frames of footage arrive when they can: such a picture is read again each time.
    if (look.includes('"type":"video"')) {
      this.pointBytes -= weigh(points);
      return points;
    }
    this.points.set(key, points);
    for (const [old, entry] of this.points) {
      if (this.pointBytes <= POINT_BUDGET || old === key) break;
      this.pointBytes -= weigh(entry);
      this.points.delete(old);
    }
    return points;
  }

  private read(source: ParticleSource, from: "edge" | "area", direction: number): EmitterPoints {
    const { gpu } = this;
    const { box, pixel } = source;
    const scale = Math.min(
      pixel,
      LONGEST / Math.max(box.width, box.height),
      Math.sqrt(AREA / (box.width * box.height)),
    );
    // A clear pixel all round, so an outline at the edge of the box is still one.
    const width = Math.ceil(box.width * scale) + 2;
    const height = Math.ceil(box.height * scale) + 2;
    const x = box.x - 1 / scale;
    const y = box.y - 1 / scale;
    const target = source.draw([scale, 0, 0, scale, -x * scale, -y * scale], width, height);
    const pixels = gpu.read(target);
    gpu.release(target);
    return emitterPoints({ pixels, width, height, x, y, step: 1 / scale }, from, direction);
  }

  private identity(part: object): number {
    let id = this.documents.get(part);
    if (id === undefined) {
      id = ++this.documentCount;
      this.documents.set(part, id);
    }
    return id;
  }

  private forget(free: boolean) {
    this.points.clear();
    this.pointBytes = 0;
    this.atlases.reset(free);
  }

  /** After a lost context: every object on the chip is gone. */
  reset(): void {
    this.forget(false);
  }

  dispose(): void {
    this.forget(true);
  }
}

/** Pixels across the largest particle the settings allow. */
const largestOf = ({ size, sizeOverLife, depth = 0 }: ParticlesProps) =>
  size[1] * Math.max(1, ...(sizeOverLife ?? []).map((s) => s.v)) * 2 ** depth || 1;

const weigh = (points: EmitterPoints) =>
  points.places.byteLength + points.colors.byteLength + points.along.byteLength;

const instances = ({ data, count }: ParticleBatch): Instances => ({
  data,
  count,
  stride: PARTICLE_STRIDE,
  attributes: { aSpot: [0, 4], aColor: [4, 4], aTail: [8, 4] },
});
