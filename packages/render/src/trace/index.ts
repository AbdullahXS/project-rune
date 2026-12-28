/** The path traced scenes of one frame, from the scene renderer's own objects and materials. */
import type { SceneFrame } from "@rune/motion";
import { HalfFloatType, LinearFilter, WebGLRenderTarget } from "three";
import type { Gpu, Target } from "../gpu/gpu.ts";
import type { Drawn } from "../scene/objects.ts";
import type { Preset } from "../scene/studio-sets.ts";
import { ExportError } from "../types.ts";
import { countTriangles, MAX_TRIANGLES, Surfaces, type TraceMesh, traceMesh } from "./geometry.ts";
import type { TraceOptions } from "./options.ts";
import { type Sky, studioSky } from "./sky.ts";
import { Tracer } from "./tracer.ts";

/** Sums to an average, where the first rows may be one path ahead. */
export const AVERAGE = `
uniform sampler2D uTex;
uniform float uCount;
uniform vec3 uAhead;
out vec4 o;
void main() {
  vec2 p = gl_FragCoord.xy;
  float n = uCount + (p.y < uAhead.y || p.y < uAhead.z && p.x < uAhead.x ? 1.0 : 0.0);
  vec4 c = texelFetch(uTex, ivec2(p), 0);
  o = n > 0.0 ? max(c / n, 0.0) : vec4(0.0);
}`;

/** Haze is worked out by the quick renderer only. */
export const canTrace = (frame: SceneFrame) => !(frame.haze && frame.haze.density > 0);

interface Job {
  tracer: Tracer;
  used: boolean;
}

export class Traces {
  private readonly jobs = new Map<string, Job>();
  private readonly skies = new Map<Preset, Sky>();
  private readonly gpu: Gpu;

  constructor(gpu: Gpu) {
    this.gpu = gpu;
  }

  get bytes() {
    let sum = 0;
    for (const { tracer } of this.jobs.values()) sum += tracer.bytes;
    return sum;
  }

  /** The picture of a scene, begun when it is asked for the first time. */
  get(scene: {
    frame: SceneFrame;
    moments: readonly SceneFrame[];
    width: number;
    height: number;
    options: TraceOptions;
    build(frame: SceneFrame): readonly Drawn[];
    sky(): { sky: Sky; weight: number } | null;
    /** Fills a buffer with what lies behind; null when nothing does. */
    backdrop: ((into: Target) => void) | null;
  }): Tracer {
    const { frame, moments, width, height, options } = scene;
    const key = `${width}x${height}|${JSON.stringify([frame, moments, options])}`;
    const held = this.jobs.get(key);
    if (held) {
      held.used = true;
      return held.tracer;
    }
    const surfaces = new Surfaces();
    const shapes = new Map<string, TraceMesh>();
    let room = MAX_TRIANGLES;
    let most = moments.length;
    const list: { frame: SceneFrame; mesh: TraceMesh }[] = [];
    for (const moment of moments) {
      if (list.length >= most) break;
      const shape = JSON.stringify(moment.solids);
      let mesh = shapes.get(shape);
      if (!mesh) {
        const drawn = scene.build(moment);
        const count = countTriangles(drawn);
        if (count > MAX_TRIANGLES) {
          throw new ExportError(
            "too-large",
            `This scene has ${Math.round(count / 1e5) / 10} million triangles, more than ray tracing can hold. Lower its copies or subdivisions, or export without ray tracing.`,
          );
        }
        // Shapes that change within the shutter are held as often as there is room for them.
        if (count > room) most = list.length;
        if (list.length >= most) break;
        room -= count;
        mesh = traceMesh(drawn, surfaces.of);
        shapes.set(shape, mesh);
      }
      list.push({ frame: moment, mesh });
    }
    const light = frame.environment.intensity > 0 ? scene.sky() : null;
    let backdrop: Target | null = null;
    if (scene.backdrop) {
      const target = new WebGLRenderTarget(width, height, {
        type: HalfFloatType,
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        depthBuffer: false,
      });
      backdrop = { target, texture: target.texture, width, height, kind: "color" };
      scene.backdrop(backdrop);
    }
    const tracer = new Tracer(this.gpu, {
      width,
      height,
      samples: Math.max(1, Math.round(options.samples)),
      clean: options.clean,
      moments: list,
      surfaces: surfaces.table,
      sky: light?.sky ?? null,
      skyWeight: (light?.weight ?? 0) * frame.environment.intensity,
      scale: extent(list, frame),
      backdrop,
    });
    this.jobs.set(key, { tracer, used: true });
    return tracer;
  }

  studio(preset: Preset): Sky {
    let sky = this.skies.get(preset);
    if (!sky) {
      sky = studioSky(preset);
      this.skies.set(preset, sky);
    }
    return sky;
  }

  /** Works on the scenes of the last frame for some milliseconds. 1 when all are finished. */
  async refine(patience: number): Promise<number> {
    const open = [...this.jobs.values()].filter((j) => !j.tracer.finished);
    for (const { tracer } of open) await tracer.refine(patience / open.length);
    const all = [...this.jobs.values()];
    return all.length ? all.reduce((sum, j) => sum + j.tracer.progress, 0) / all.length : 1;
  }

  /** Forgets scenes the last frame did not show. */
  endFrame() {
    for (const [key, job] of this.jobs) {
      if (!job.used) {
        job.tracer.dispose();
        this.jobs.delete(key);
      }
      job.used = false;
    }
  }

  clear() {
    for (const { tracer } of this.jobs.values()) tracer.dispose();
    this.jobs.clear();
  }
}

/** How large the scene is around the camera: the measure for what counts as near. */
function extent(moments: readonly { mesh: TraceMesh }[], frame: SceneFrame): number {
  const low = [12, 13, 14].map((i) => frame.camera.matrix[i] as number);
  const high = [...low];
  for (const { mesh } of moments) {
    for (let i = 0; i < mesh.corners.length; i++) {
      const v = mesh.corners[i] as number;
      const k = i % 3;
      if (v < (low[k] as number)) low[k] = v;
      if (v > (high[k] as number)) high[k] = v;
    }
  }
  return Math.max(1, Math.hypot(...low.map((v, k) => (high[k] as number) - v)) / 2);
}
