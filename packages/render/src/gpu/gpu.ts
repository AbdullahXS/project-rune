import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  Camera,
  CustomBlending,
  DoubleSide,
  FloatType,
  GLSL3,
  HalfFloatType,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  type IUniform,
  LinearFilter,
  Mesh,
  NearestFilter,
  NoBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RawShaderMaterial,
  RGBAFormat,
  Scene,
  Sphere,
  type Texture,
  UnsignedByteType,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import type { RendererLimits } from "../types.ts";

/** `light` adds colour but lets opacity only cover, so it stays a coverage. */
export type Blend = "none" | "over" | "add" | "light";
export type TargetKind = "color" | "float" | "nearest";
export type Uniforms = Record<string, number | number[] | Float32Array | Texture | null>;
export interface Scissor {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Target {
  readonly target: WebGLRenderTarget;
  readonly texture: Texture;
  readonly width: number;
  readonly height: number;
  readonly kind: TargetKind;
}

/** One quad drawn many times; `data` holds `stride` numbers for each. */
export interface Instances {
  data: Float32Array;
  stride: number;
  count: number;
  /** Where each vertex attribute starts within one, and how many numbers it takes. */
  attributes: Record<string, readonly [offset: number, size: number]>;
}

interface Instanced {
  geometry: InstancedBufferGeometry;
  buffer: InstancedInterleavedBuffer;
}

const CORNERS = new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]);

interface Pooled extends Target {
  used: number;
}

const HEADER = `precision highp float;
precision highp int;
precision highp sampler2D;
`;

const SCREEN_VERTEX = `${HEADER}
in vec2 position;
out vec2 vUv;
void main() {
  vUv = position;
  gl_Position = vec4(position * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * Framebuffer row 0 is the top of the picture everywhere (canvas textures are not flipped), so
 * gl_FragCoord is the picture position. Only the final copy to the canvas flips.
 */
const QUAD_VERTEX = `${HEADER}
in vec2 position;
uniform vec4 uRect;
uniform vec4 uLinear;
uniform vec2 uOffset;
uniform vec2 uSize;
out vec2 vUv;
out vec2 vLocal;
void main() {
  vUv = position;
  vLocal = uRect.xy + position * uRect.zw;
  vec2 p = vec2(uLinear.x * vLocal.x + uLinear.z * vLocal.y,
                uLinear.y * vLocal.x + uLinear.w * vLocal.y) + uOffset;
  gl_Position = vec4(p / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Bytes of pictures on their way to the chip before waiting for it. */
const QUEUE = 256 * 1024 * 1024;

const weigh = (t: Target) => t.width * t.height * (t.kind === "color" ? 8 : 16);

/** The thin layer over three: programs, full-screen passes, quads and a pool of buffers. */
export class Gpu {
  readonly three: WebGLRenderer;
  readonly limits: RendererLimits;
  private readonly scene = new Scene();
  private readonly camera = new Camera();
  private readonly mesh: Mesh<BufferGeometry, RawShaderMaterial>;
  private materials = new Map<string, RawShaderMaterial>();
  /** By layout; a buffer grows when more is asked of it and is reused until then. */
  private instances = new Map<string, Instanced>();
  private free = new Map<string, Pooled[]>();
  private busy = new Set<Pooled>();
  /** Lookup textures owned by this context. */
  readonly tables = new Map<string, Texture>();
  private frame = 0;
  private queued = 0;
  private readonly size = new Vector2();
  private readonly floatLinear: boolean;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.three = new WebGLRenderer({
      canvas,
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
    });
    this.three.autoClear = false;
    const gl = this.three.getContext() as WebGL2RenderingContext;
    const highRange = Boolean(
      gl.getExtension("EXT_color_buffer_float") ?? gl.getExtension("EXT_color_buffer_half_float"),
    );
    this.floatLinear = Boolean(
      gl.getExtension("OES_texture_float_linear") && gl.getExtension("EXT_float_blend"),
    );
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    this.limits = {
      maxSize: Math.min(
        gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
        gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
        viewport[0] as number,
        viewport[1] as number,
      ),
      highRange,
      device: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    };
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(CORNERS, 2));
    // The vertex shaders place every vertex; three only must not try to measure them.
    geometry.boundingSphere = new Sphere();
    this.mesh = new Mesh(geometry);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  /**
   * Counts pictures handed to the chip and waits for it whenever many are on their way. Drawing
   * them is only queued, so a frame with hundreds (an outline that changes within motion blur)
   * would otherwise hold them all at once: gigabytes, until the browser gives up on the chip.
   */
  handed(bytes: number) {
    this.queued += bytes;
    if (this.queued < QUEUE) return;
    this.queued = 0;
    const gl = this.three.getContext() as WebGL2RenderingContext;
    this.three.setRenderTarget(null);
    // `finish` returns early in browsers; reading a pixel back does not.
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  /** Sizes the canvas. three keeps its own viewport for it, so it has to do the resizing. */
  resize(width: number, height: number) {
    const size = this.three.getSize(this.size);
    const canvas = this.three.domElement;
    if (
      size.x === width &&
      size.y === height &&
      canvas.width === width &&
      canvas.height === height
    ) {
      return;
    }
    this.three.setSize(width, height, false);
  }

  get lost(): boolean {
    return this.three.getContext().isContextLost();
  }

  private material(vertex: string, fragment: string, blend: Blend, uniforms: Uniforms) {
    const key = `${blend}${vertex}${fragment}`;
    let material = this.materials.get(key);
    if (!material) {
      material = new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: vertex.startsWith(HEADER) ? vertex : `${HEADER}${vertex}`,
        fragmentShader: `${HEADER}${fragment}`,
        depthTest: false,
        depthWrite: false,
        side: DoubleSide,
        transparent: blend !== "none",
        blending: blend === "none" ? NoBlending : CustomBlending,
        blendEquation: AddEquation,
        blendSrc: OneFactor,
        blendDst: blend === "add" || blend === "light" ? OneFactor : OneMinusSrcAlphaFactor,
        ...(blend === "light" && {
          blendSrcAlpha: OneFactor,
          blendDstAlpha: OneMinusSrcAlphaFactor,
        }),
      });
      this.materials.set(key, material);
    }
    for (const [name, value] of Object.entries(uniforms)) {
      const uniform = material.uniforms[name] as IUniform | undefined;
      if (uniform) uniform.value = value;
      else material.uniforms[name] = { value };
    }
    material.uniformsNeedUpdate = true;
    return material;
  }

  private draw(material: RawShaderMaterial, out: Target | null, scissor?: Scissor) {
    if (out) {
      out.target.scissorTest = Boolean(scissor);
      if (scissor) out.target.scissor.set(scissor.x, scissor.y, scissor.width, scissor.height);
      else out.target.scissor.set(0, 0, out.width, out.height);
    }
    this.three.setRenderTarget(out?.target ?? null);
    this.mesh.material = material;
    this.three.render(this.scene, this.camera);
  }

  /** A shader over every pixel of `out` (the canvas when null). `uSize` is set for it. */
  pass(
    fragment: string,
    uniforms: Uniforms,
    out: Target | null,
    options: { blend?: Blend; scissor?: Scissor | undefined } = {},
  ) {
    const size = out ?? this.three.domElement;
    const all = { ...uniforms, uSize: [size.width, size.height] };
    const material = this.material(SCREEN_VERTEX, fragment, options.blend ?? "none", all);
    this.draw(material, out, options.scissor);
  }

  /** A rectangle of layer pixels, `[a, b, c, d, e, f]` taking it to pixels of `out`. */
  quad(
    fragment: string,
    uniforms: Uniforms,
    out: Target,
    matrix: readonly number[],
    rect: { x: number; y: number; width: number; height: number },
    blend: Blend = "over",
  ) {
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = matrix;
    const all = {
      ...uniforms,
      uRect: [rect.x, rect.y, rect.width, rect.height],
      uLinear: [a, b, c, d],
      uOffset: [e, f],
      uSize: [out.width, out.height],
    };
    this.draw(this.material(QUAD_VERTEX, fragment, blend, all), out);
  }

  /**
   * One draw call for `instances.count` quads. The vertex shader gets `in vec2 position` (the
   * corner, 0 to 1), the attributes of one instance and `uSize`.
   */
  instanced(
    vertex: string,
    fragment: string,
    uniforms: Uniforms,
    instances: Instances,
    out: Target,
    blend: Blend = "over",
  ) {
    const { data, count } = instances;
    if (count < 1) return;
    const { geometry, buffer } = this.instanceBuffer(instances);
    buffer.array.set(data.subarray(0, count * instances.stride));
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0, count * instances.stride);
    buffer.needsUpdate = true;
    geometry.instanceCount = count;
    const all = { ...uniforms, uSize: [out.width, out.height] };
    const material = this.material(vertex, fragment, blend, all);
    const quad = this.mesh.geometry;
    this.mesh.geometry = geometry;
    this.draw(material, out);
    this.mesh.geometry = quad;
    this.handed(count * instances.stride * 4);
  }

  private instanceBuffer({ stride, count, attributes }: Instances): Instanced {
    const layout = `${stride}${JSON.stringify(attributes)}`;
    const held = this.instances.get(layout);
    if (held && held.buffer.count >= count) return held;
    held?.geometry.dispose();
    let room = 1024;
    while (room < count) room *= 2;
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(CORNERS.slice(), 2));
    const buffer = new InstancedInterleavedBuffer(new Float32Array(room * stride), stride);
    for (const [name, [offset, size]] of Object.entries(attributes)) {
      geometry.setAttribute(name, new InterleavedBufferAttribute(buffer, size, offset));
    }
    geometry.boundingSphere = new Sphere();
    const made = { geometry, buffer };
    this.instances.set(layout, made);
    return made;
  }

  /** Graphics memory held by buffers, in use or waiting. */
  get bytes(): number {
    let sum = 0;
    for (const { buffer } of this.instances.values()) sum += buffer.array.byteLength;
    for (const e of this.busy) sum += weigh(e);
    for (const list of this.free.values()) for (const e of list) sum += weigh(e);
    return sum;
  }

  /** A buffer from the pool, contents undefined. Give it back with `release`. */
  acquire(width: number, height: number, kind: TargetKind = "color"): Target {
    const key = `${width}x${height}:${kind}`;
    let entry = this.free.get(key)?.pop();
    if (!entry) {
      const nearest = kind === "nearest";
      const type = !this.limits.highRange
        ? UnsignedByteType
        : nearest || (kind === "float" && this.floatLinear)
          ? FloatType
          : HalfFloatType;
      const target = new WebGLRenderTarget(width, height, {
        format: RGBAFormat,
        type,
        minFilter: nearest ? NearestFilter : LinearFilter,
        magFilter: nearest ? NearestFilter : LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
        generateMipmaps: false,
      });
      entry = { target, texture: target.texture, width, height, kind, used: 0 };
    }
    entry.used = this.frame;
    this.busy.add(entry);
    return entry;
  }

  release(target: Target) {
    const entry = target as Pooled;
    if (!this.busy.delete(entry)) return;
    const key = `${entry.width}x${entry.height}:${entry.kind}`;
    const list = this.free.get(key);
    if (list) list.push(entry);
    else this.free.set(key, [entry]);
  }

  clear(out: Target, color: readonly number[] = [0, 0, 0, 0]) {
    const [r = 0, g = 0, b = 0, a = 0] = color;
    out.target.scissorTest = false;
    this.three.setRenderTarget(out.target);
    const gl = this.three.getContext();
    gl.clearColor(r, g, b, a);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // three caches the clear colour; put its own back.
    gl.clearColor(0, 0, 0, 0);
  }

  read(from: Target): Float32Array {
    const size = from.width * from.height * 4;
    const out = new Float32Array(size);
    const gl = this.three.getContext() as WebGL2RenderingContext;
    this.three.setRenderTarget(from.target);
    if (this.limits.highRange) {
      gl.readPixels(0, 0, from.width, from.height, gl.RGBA, gl.FLOAT, out);
    } else {
      const bytes = new Uint8Array(size);
      gl.readPixels(0, 0, from.width, from.height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      for (let i = 0; i < size; i++) out[i] = (bytes[i] as number) / 255;
    }
    return out;
  }

  /**
   * Ends a frame: returns every buffer to the pool and frees those the last frames did not need.
   * A growing layer asks for a new size every frame, so keeping them longer fills any chip.
   */
  endFrame() {
    for (const entry of [...this.busy]) this.release(entry);
    this.frame++;
    for (const [key, list] of this.free) {
      const keep = list.filter((e) => {
        if (this.frame - e.used < 3) return true;
        e.target.dispose();
        return false;
      });
      if (keep.length) this.free.set(key, keep);
      else this.free.delete(key);
    }
  }

  /** After a lost context every GPU object is gone; forget them so they are made again. */
  reset() {
    this.queued = 0;
    this.free.clear();
    this.busy.clear();
    this.materials.clear();
    this.instances.clear();
    this.tables.clear();
  }

  dispose() {
    this.endFrame();
    for (const list of this.free.values()) for (const e of list) e.target.dispose();
    for (const material of this.materials.values()) material.dispose();
    for (const table of this.tables.values()) table.dispose();
    for (const { geometry } of this.instances.values()) geometry.dispose();
    this.mesh.geometry.dispose();
    this.reset();
    this.three.dispose();
  }
}
