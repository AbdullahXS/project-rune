/**
 * A path traced picture of one scene, made in small steps: tile by tile, one path per pixel at a
 * time, and never more at once than the graphics chip does in a fraction of a second. So the page
 * stays alive, the picture can be looked at and given up at any time, and no driver steps in.
 */
import { type SceneFrame, SENSOR_WIDTH } from "@rune/motion";
import {
  BufferAttribute,
  BufferGeometry,
  Camera,
  CustomBlending,
  DataTexture,
  FloatType,
  GLSL3,
  HalfFloatType,
  type IUniform,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NearestFilter,
  NoBlending,
  OneFactor,
  RawShaderMaterial,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  Sphere,
  type Texture,
  WebGLArrayRenderTarget,
  WebGLRenderTarget,
} from "three";
import type { Gpu, Target } from "../gpu/gpu.ts";
import { apertureRadius, focusDistance } from "../scene/lens.ts";
import { describeLight, LIGHT_KIND } from "../scene/lights.ts";
import { inverseNeutral, toLinear } from "../scene/tone.ts";
import type { V3 } from "../scene/volume.ts";
import { JOIN, REACH, SMOOTH, SPLIT } from "./denoise.ts";
import {
  depthOf,
  packNodes,
  packTriangles,
  type TraceMesh,
  type TraceSurfaces,
} from "./geometry.ts";
import { TRACE } from "./shader.ts";
import type { Sky } from "./sky.ts";
import { growTree } from "./tree.ts";

export interface TraceMoment {
  frame: SceneFrame;
  mesh: TraceMesh;
}
export interface TraceInput {
  width: number;
  height: number;
  /** Light paths per pixel. */
  samples: number;
  /** Takes the grain out at the end. */
  clean: boolean;
  moments: TraceMoment[];
  surfaces: TraceSurfaces;
  sky: Sky | null;
  /** What a floor shows of the sky, as the quick picture weighs it. */
  skyWeight: number;
  /** Radius around everything. */
  scale: number;
  backdrop: Target | null;
}

const VERTEX = `precision highp float;
in vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }`;
const HEADER = `precision highp float;
precision highp int;
precision highp sampler2D;
`;
/** How long the chip may work at a stretch, in milliseconds. */
const STRETCH = 60;
const BOUNCES = 12;

export class Tracer {
  /** 0 to 1. */
  progress = 0;
  finished = false;
  private readonly stop = new AbortController();
  private readonly scene = new Scene();
  private readonly camera = new Camera();
  private readonly quad: Mesh<BufferGeometry, RawShaderMaterial>;
  private readonly programs = new Map<string, RawShaderMaterial>();
  private readonly sums: WebGLRenderTarget;
  private readonly textures: Texture[] = [];
  private readonly common: Record<string, unknown> = {};
  private maps: WebGLArrayRenderTarget | null = null;
  private clean: WebGLRenderTarget | null = null;
  private moment = -1;
  private stack = 8;
  private place: Record<string, unknown> = {};
  private placeTextures: Texture[] = [];
  private sample = 0;
  private x = 0;
  private y = 0;
  private tile = 48;
  private busy = false;

  private readonly gpu: Gpu;
  private readonly input: TraceInput;

  constructor(gpu: Gpu, input: TraceInput) {
    this.gpu = gpu;
    this.input = input;
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array([-1, -1, 3, -1, -1, 3]), 2),
    );
    geometry.boundingSphere = new Sphere();
    this.quad = new Mesh(geometry);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.sums = this.buffers(3);
    gpu.three.setRenderTarget(this.sums);
    this.wipe();
    this.tables();
  }

  private wipe() {
    const gl = this.gpu.three.getContext();
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  private buffers(count: number, sums = true): WebGLRenderTarget {
    const gl = this.gpu.three.getContext();
    // Sums need the full range, and blending into it is not everywhere.
    const full =
      sums && gl.getExtension("EXT_color_buffer_float") && gl.getExtension("EXT_float_blend");
    return new WebGLRenderTarget(this.input.width, this.input.height, {
      count,
      format: RGBAFormat,
      type: full ? FloatType : HalfFloatType,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
  }

  /** Numbers in a texture. They are let go once the chip has them. */
  private table(
    data: Float32Array,
    width = 4096,
    channels: 1 | 4 = 4,
    into = this.textures,
  ): DataTexture {
    const height = data.length / width / channels;
    const texture = new DataTexture(
      data as Float32Array<ArrayBuffer>,
      width,
      height,
      channels === 1 ? RedFormat : RGBAFormat,
      FloatType,
    );
    texture.needsUpdate = true;
    texture.onUpdate = () => {
      texture.image.data = null as never;
    };
    into.push(texture);
    return texture;
  }

  private tables() {
    const { surfaces, sky, backdrop, scale } = this.input;
    const { frame } = this.input.moments[0] as TraceMoment;
    const turn = (frame.environment.rotation * Math.PI) / 180;
    const background = frame.background;
    const back = background
      ? inverseNeutral([0, 1, 2].map((i) => toLinear(background[i] as number)) as V3)
      : [0, 0, 0];
    const cover = background?.[3] ?? 0;
    this.maps = this.pictures(surfaces.maps);
    Object.assign(this.common, {
      uSurfaces: this.table(surfaces.data),
      uMaps: this.maps.texture,
      uSky: sky ? this.table(sky.light.slice(), sky.width) : null,
      uSkyRow: sky ? this.table(sky.row.slice(), sky.width, 1) : null,
      uSkyRows: sky ? this.table(sky.rows.slice(), 1, 1) : null,
      uHasSky: sky !== null,
      uSkyTurn: [Math.cos(turn), Math.sin(turn), frame.environment.intensity],
      uFloorSky: this.input.skyWeight,
      uBack: [...back.map((v) => v * cover), cover],
      uBackdrop: backdrop?.texture ?? null,
      uHasBackdrop: backdrop !== null,
      uScale: scale,
      uClamp: 24,
      uBounces: BOUNCES,
      uSize: [this.input.width, this.input.height],
    });
  }

  /** Every picture on a surface as one layer of a stack, all of one size. */
  private pictures(maps: Texture[]): WebGLArrayRenderTarget {
    const longest = maps.reduce((most, m) => {
      const image = m.image as { width?: number; height?: number } | null;
      return Math.max(most, image?.width ?? 0, image?.height ?? 0);
    }, 0);
    // Half a gigabyte at most.
    const room = Math.sqrt(2 ** 29 / 8 / 1.34 / Math.max(1, maps.length));
    let size = 4;
    const most = Math.min(longest, room, 4096, this.gpu.limits.maxSize);
    while (size < longest && size * 2 <= Math.max(most, 256)) size *= 2;
    const target = new WebGLArrayRenderTarget(size, size, Math.max(1, maps.length), {
      format: RGBAFormat,
      type: HalfFloatType,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      wrapS: RepeatWrapping,
      wrapT: RepeatWrapping,
      generateMipmaps: false,
      depthBuffer: false,
    });
    target.texture.minFilter = LinearFilter;
    maps.forEach((map, layer) => {
      this.draw(
        `layout(location = 0) out vec4 o;
uniform sampler2D uMap;
uniform float uSide;
void main() { o = textureLod(uMap, gl_FragCoord.xy / uSide, 0.0); }`,
        { uMap: map, uSide: size },
        target,
        { layer },
      );
    });
    return target;
  }

  /** Puts the shapes of a moment of the shutter on the chip. */
  private async settle(index: number): Promise<void> {
    const { frame, mesh } = this.input.moments[index] as TraceMoment;
    const tree = await growTree(mesh.corners, this.stop.signal);
    if (this.stop.signal.aborted) return;
    for (const t of this.placeTextures) t.dispose();
    this.placeTextures = [];
    const { places, shade } = packTriangles(mesh, tree);
    const nodes = mesh.material.length ? tree.nodes : 0;
    this.stack = Math.min(96, Math.ceil((depthOf(tree) + 2) / 8) * 8);
    const lights = frame.lights.map(describeLight).filter((l) => Math.max(...l.color) > 0);
    const rows = lights.flatMap((l) => [
      ...l.position,
      l.kind,
      ...l.direction,
      0,
      ...l.color,
      0,
      ...l.halfWidth,
      l.cosOuter,
      ...l.halfHeight,
      l.cosInner,
      l.kind === LIGHT_KIND.area ? 0 : l.size,
      l.shadow ? 1 : 0,
      0,
      0,
    ]);
    const list = this.placeTextures;
    const lamps = this.table(Float32Array.from(rows.length ? rows : Array(24).fill(0)), 6, 4, list);
    const { camera, ground } = frame;
    const tanX = SENSOR_WIDTH / 2 / camera.lens;
    this.place = {
      uPlaces: this.table(places, 4096, 4, list),
      uShade: this.table(shade, 4096, 4, list),
      uNodes: this.table(packNodes(tree), 4096, 4, list),
      uNodeCount: nodes,
      uLights: lamps,
      uLightCount: lights.length,
      uCamera: camera.matrix,
      uTan: [tanX, (tanX * this.input.height) / this.input.width],
      uLens: [apertureRadius(camera), camera.blur ? focusDistance(camera) : 1000],
      uHasFloor: ground !== undefined,
      uFloor: ground ? [ground.y, ground.shadow, ground.reflection, ground.softness] : [0, 0, 0, 0],
    };
    this.moment = index;
  }

  private program(fragment: string, add: boolean): RawShaderMaterial {
    const key = `${add ? "+" : ""}${fragment}`;
    let program = this.programs.get(key);
    if (!program) {
      program = new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: VERTEX,
        fragmentShader: `${HEADER}${fragment}`,
        depthTest: false,
        depthWrite: false,
        transparent: add,
        blending: add ? CustomBlending : NoBlending,
        ...(add && { blendSrc: OneFactor, blendDst: OneFactor }),
      });
      this.programs.set(key, program);
    }
    return program;
  }

  private draw(
    fragment: string,
    uniforms: Record<string, unknown>,
    out: WebGLRenderTarget | WebGLArrayRenderTarget,
    how: { add?: boolean; layer?: number; part?: [number, number, number, number] } = {},
  ) {
    const program = this.program(fragment, how.add === true);
    for (const [name, value] of Object.entries(uniforms)) {
      const known = program.uniforms[name] as IUniform | undefined;
      if (known) known.value = value;
      else program.uniforms[name] = { value };
    }
    program.uniformsNeedUpdate = true;
    this.quad.material = program;
    const { three } = this.gpu;
    if (how.part) {
      out.scissorTest = true;
      out.scissor.set(...how.part);
    } else out.scissorTest = false;
    three.setRenderTarget(out, how.layer ?? 0);
    three.render(this.scene, this.camera);
    out.scissorTest = false;
    three.setRenderTarget(null);
  }

  /** Works for about `patience` milliseconds, then says how far it is. */
  async refine(patience: number): Promise<number> {
    if (this.finished || this.busy) return this.progress;
    this.busy = true;
    const until = performance.now() + patience;
    try {
      do {
        const { samples, moments } = this.input;
        // Moments one after the other: each has shapes of its own.
        const index = Math.min(
          moments.length - 1,
          Math.floor((this.sample * moments.length) / samples),
        );
        if (index !== this.moment) {
          await this.settle(index);
          if (this.gone) return this.progress;
          await this.compiled();
        }
        if (this.gone) return this.progress;
        const started = performance.now();
        this.some();
        await this.arrived();
        if (this.gone) return this.progress;
        this.pace(performance.now() - started);
      } while (!this.finished && performance.now() < until);
    } finally {
      this.busy = false;
    }
    return this.progress;
  }

  private get gone() {
    return this.stop.signal.aborted || this.gpu.lost;
  }

  /** Until the driver has made the program, which takes seconds on some, without holding the page. */
  private async compiled() {
    const { three } = this.gpu;
    this.quad.material = this.program(TRACE(this.stack), true);
    three.setRenderTarget(this.sums);
    const made = three.compileAsync(this.scene, this.camera);
    three.setRenderTarget(null);
    await made;
  }

  /** The next tile. */
  private some() {
    const { width, height, samples } = this.input;
    const size = Math.max(16, Math.round(this.tile / 16) * 16);
    const w = Math.min(size, width - this.x);
    const h = Math.min(this.row || size, height - this.y);
    if (!this.row) this.row = h;
    this.draw(
      TRACE(this.stack),
      { ...this.common, ...this.place, uSample: this.sample },
      this.sums,
      { add: true, part: [this.x, this.y, w, h] },
    );
    this.x += w;
    if (this.x >= width) {
      this.x = 0;
      this.y += h;
      this.row = 0;
    }
    if (this.y >= height) {
      this.y = 0;
      this.sample++;
    }
    const share = (this.y + (this.row * this.x) / width) / height;
    this.progress = Math.min(1, (this.sample + share) / samples);
    if (this.sample >= samples) {
      this.finished = true;
      this.progress = 1;
    }
  }
  /** Height of the tiles in the row being drawn. */
  private row = 0;

  /** Larger or smaller tiles, after what the last one took on this machine. */
  private pace(took: number) {
    const k = Math.min(2, Math.max(0.5, Math.sqrt(STRETCH / Math.max(1, took))));
    this.tile = Math.min(4096, Math.max(16, this.tile * k));
  }

  /** Until the chip has done what it was given. */
  private async arrived() {
    const gl = this.gpu.three.getContext() as WebGL2RenderingContext;
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!fence) return;
    const channel = new MessageChannel();
    let wake = () => {};
    channel.port1.onmessage = () => wake();
    try {
      while (!this.gone) {
        await new Promise<void>((done) => {
          wake = done;
          channel.port2.postMessage(null);
        });
        const state = gl.clientWaitSync(fence, 0, 0);
        if (state !== gl.TIMEOUT_EXPIRED) break;
      }
    } finally {
      channel.port1.close();
      gl.deleteSync(fence);
    }
  }

  /**
   * The picture so far: light premultiplied with cover, first row at the bottom, and how many paths
   * each pixel has. Below row `y`, and in the row of tiles above it left of `x`, it is one more.
   */
  show(): { texture: Texture; count: number; ahead: [x: number, y: number, top: number] } {
    if (this.finished && this.input.clean && this.input.samples > 1) {
      this.clean ??= this.cleaned();
      return { texture: this.clean.texture, count: 1, ahead: [0, 0, 0] };
    }
    const { texture } = this.sums;
    return { texture, count: this.sample, ahead: [this.x, this.y, this.y + this.row] };
  }

  /** Whether the first pass is still on its way: nothing whole to show yet. */
  get blank() {
    return this.sample === 0;
  }

  private cleaned(): WebGLRenderTarget {
    const [light, albedo, place] = this.sums.textures as [Texture, Texture, Texture];
    const uCount = this.input.samples;
    let from = this.buffers(2, false);
    let to = this.buffers(2, false);
    this.draw(SPLIT, { uLight: light, uAlbedo: albedo, uCount }, from);
    for (const uReach of REACH) {
      const [uLight, uSpread] = from.textures;
      this.draw(SMOOTH, { uLight, uSpread, uPlace: place, uCount, uReach }, to);
      [from, to] = [to, from];
    }
    const out = this.buffers(1, false);
    this.draw(JOIN, { uLight: from.textures[0], uAlbedo: albedo, uCount }, out);
    from.dispose();
    to.dispose();
    return out;
  }

  get bytes() {
    const { width, height } = this.input;
    const own = [...this.textures, ...this.placeTextures].reduce((sum, t) => {
      const image = t.image as { width: number; height: number };
      return sum + image.width * image.height * (t.format === RedFormat ? 4 : 16);
    }, 0);
    return own + width * height * 16 * (this.clean ? 4 : 3);
  }

  dispose() {
    this.stop.abort(new DOMException("Stopped", "AbortError"));
    this.sums.dispose();
    this.maps?.dispose();
    this.input.backdrop?.target.dispose();
    this.clean?.dispose();
    for (const t of [...this.textures, ...this.placeTextures]) t.dispose();
    for (const p of this.programs.values()) p.dispose();
    this.quad.geometry.dispose();
  }
}
