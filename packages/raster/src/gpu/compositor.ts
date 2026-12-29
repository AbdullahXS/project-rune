/**
 * The same compositing as `../compose.ts`, on the graphics chip. Pixels go up once per layer and
 * view; the finished view comes back as a picture. Filters and transforms still run on the
 * processor, and their results go up like any other pixels.
 *
 * Differs from the processor's result by at most 2 of 255 per channel (`e2e/photo.spec.ts`), apart
 * from modes and adjustments with steps in them, where a pixel exactly on a step may fall either way.
 */
import { LAYER_BLEND_MODES, type LayerBlendMode } from "@rune/document";
import { BLEND_FUNCTIONS, COLOR, Gpu, NOISE, type Target } from "@rune/render/gpu";
import {
  ClampToEdgeWrapping,
  DataTexture,
  FloatType,
  NearestFilter,
  RedFormat,
  RGBAFormat,
  type Texture,
  UnsignedByteType,
} from "three";
import type { Adjust } from "../adjust.ts";
import { compose, type Kernel, type LayerReader, maskToDraw, type Step } from "../compose.ts";
import type { BlendMode, Layer, Picture, PixelLayer } from "../model.ts";
import type { Rect } from "../surface.ts";
import { type Recipe, recipe } from "./adjust.glsl.ts";

const codeOf = (mode: BlendMode) =>
  mode === "dissolve"
    ? 24
    : mode === "darker-color"
      ? 25
      : mode === "lighter-color"
        ? 26
        : LAYER_BLEND_MODES.indexOf(mode as LayerBlendMode);

/** Buffers hold colour that is not multiplied by opacity, as on the processor. */
const BLEND = `${COLOR}${NOISE}${BLEND_FUNCTIONS}
uniform sampler2D uBack, uSource, uMask;
uniform float uOpacity, uHasMask, uInside;
uniform int uMode;
uniform vec2 uOrigin;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 b = texelFetch(uBack, p, 0);
  vec4 s = texelFetch(uSource, p, 0);
  float sa = s.a * uOpacity;
  if (uHasMask > 0.5) sa *= texelFetch(uMask, p, 0).r;
  o = b;
  if (sa <= 0.0) return;
  if (uMode == 24) {
    if (hash3(ivec3(p + ivec2(uOrigin), 0)).x >= sa) return;
    sa = 1.0;
  }
  if (uInside > 0.5 && b.a <= 0.0) return;
  if (b.a <= 0.0) { o = vec4(s.rgb, sa); return; }
  vec3 m = s.rgb;
  if (uMode == 25) m = lum(s.rgb) < lum(b.rgb) ? s.rgb : b.rgb;
  else if (uMode == 26) m = lum(s.rgb) < lum(b.rgb) ? b.rgb : s.rgb;
  else if (uMode > 0 && uMode < 24) m = blendColor(uMode, b.rgb, s.rgb);
  if (uInside > 0.5) { o = vec4(mix(b.rgb, m, sa), b.a); return; }
  float a = sa + b.a * (1.0 - sa);
  o = vec4((s.rgb * sa * (1.0 - b.a) + b.rgb * b.a * (1.0 - sa) + m * sa * b.a) / a, a);
}`;

const MIX = `
uniform sampler2D uBack, uSource, uMask;
uniform float uOpacity, uHasMask;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 b = texelFetch(uBack, p, 0);
  vec4 s = texelFetch(uSource, p, 0);
  float t = uOpacity * (uHasMask > 0.5 ? texelFetch(uMask, p, 0).r : 1.0);
  float a = mix(b.a, s.a, t);
  o = a > 0.0 ? vec4((b.rgb * b.a * (1.0 - t) + s.rgb * s.a * t) / a, a) : b;
}`;

const COPY = `
uniform sampler2D uTex;
out vec4 o;
void main() { o = texelFetch(uTex, ivec2(gl_FragCoord.xy), 0); }`;

/** To the canvas, whose first row is the lowest. */
const SHOW = `
uniform sampler2D uTex;
uniform vec2 uSize;
out vec4 o;
void main() {
  vec4 c = texelFetch(uTex, ivec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y), 0);
  o = vec4(clamp(c.rgb, 0.0, 1.0) * c.a, c.a);
}`;

const adjustShader = (r: Recipe) =>
  `${COLOR}
uniform sampler2D uTex, uTable;
${r.head ?? ""}
out vec4 o;
void main() {
  vec4 src = texelFetch(uTex, ivec2(gl_FragCoord.xy), 0);
  vec3 c = clamp(src.rgb, 0.0, 1.0);
  ${r.body}
  o = vec4(clamp(c, 0.0, 1.0), uWhole > 0.5 ? src.a : 1.0);
}`.replace(
    "uniform sampler2D uTex, uTable;",
    "uniform sampler2D uTex, uTable;\nuniform float uWhole;",
  );

interface Held {
  texture: DataTexture;
  source: unknown;
  bytes: number;
}
const HOLD = 160 * 1024 * 1024;

export class GpuCompositor {
  private readonly gpu: Gpu;
  private readonly canvas: OffscreenCanvas;
  /** Pixels already on the chip, by layer, place and size. The least used go first. */
  private readonly held = new Map<string, Held>();
  private readonly recipes = new WeakMap<Adjust, { recipe: Recipe; table: DataTexture | null }>();
  private readonly tables: DataTexture[] = [];

  /** `space`: what the pixels mean, which the bitmaps it makes have to say. */
  constructor(space: PredefinedColorSpace = "srgb") {
    this.canvas = new OffscreenCanvas(4, 4);
    this.gpu = new Gpu(this.canvas);
    const gl = this.canvas.getContext("webgl2");
    if (gl && space !== "srgb") gl.drawingBufferColorSpace = space;
    // Said by the browser itself: where it cannot, the processor draws.
    if (space !== "srgb" && gl?.drawingBufferColorSpace !== space) {
      this.gpu.dispose();
      throw new Error("This browser draws only sRGB with the graphics chip");
    }
    if (!this.gpu.limits.highRange) {
      this.gpu.dispose();
      throw new Error("This graphics chip has no buffers with enough depth");
    }
  }

  get lost(): boolean {
    return this.gpu.lost;
  }
  get maxSize(): number {
    return this.gpu.limits.maxSize;
  }
  get device(): string {
    return this.gpu.limits.device;
  }
  get bytes(): number {
    let sum = this.gpu.bytes;
    for (const h of this.held.values()) sum += h.bytes;
    return sum;
  }

  /** The finished picture inside `rect` as a bitmap. */
  render(p: Picture, reader: LayerReader, rect: Rect, level: number): ImageBitmap {
    const { gpu } = this;
    gpu.resize(rect.width, rect.height);
    const kernel = new GpuKernel(this, gpu, reader, rect, level);
    const done = compose(p, kernel);
    gpu.pass(SHOW, { uTex: done.texture }, null);
    gpu.endFrame();
    this.trim();
    return this.canvas.transferToImageBitmap();
  }

  /** The texture kept under `key`, made anew when `source` is not what it was made from. */
  texture(
    key: string,
    source: unknown,
    rect: Rect,
    channels: 1 | 4,
    read: () => Uint8ClampedArray,
  ): Texture {
    const now = this.held.get(key);
    if (now) {
      this.held.delete(key);
      if (now.source === source) {
        this.held.set(key, now);
        return now.texture;
      }
      now.texture.dispose();
    }
    const px = read();
    const texture = new DataTexture(
      new Uint8Array(px.buffer as ArrayBuffer),
      rect.width,
      rect.height,
      channels === 4 ? RGBAFormat : RedFormat,
      UnsignedByteType,
    );
    this.settle(texture);
    this.held.set(key, { texture, source, bytes: px.byteLength });
    this.gpu.handed(px.byteLength);
    return texture;
  }
  private settle(texture: DataTexture) {
    texture.minFilter = texture.magFilter = NearestFilter;
    texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
    texture.unpackAlignment = 1;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
  }

  recipeOf(a: Adjust): { recipe: Recipe; table: DataTexture | null } {
    let made = this.recipes.get(a);
    if (made) return made;
    const r = recipe(a);
    let table: DataTexture | null = null;
    if (r.table) {
      table = new DataTexture(
        r.table.data as Float32Array<ArrayBuffer>,
        r.table.width,
        r.table.height,
        RGBAFormat,
        FloatType,
      );
      this.settle(table);
      this.tables.push(table);
      if (this.tables.length > 24) this.tables.shift()?.dispose();
    }
    made = { recipe: r, table };
    this.recipes.set(a, made);
    return made;
  }

  private trim(): void {
    let sum = 0;
    for (const h of this.held.values()) sum += h.bytes;
    for (const [key, h] of this.held) {
      if (sum <= HOLD) break;
      h.texture.dispose();
      this.held.delete(key);
      sum -= h.bytes;
    }
  }

  dispose(): void {
    for (const h of this.held.values()) h.texture.dispose();
    for (const t of this.tables) t.dispose();
    this.held.clear();
    this.gpu.dispose();
  }
}

class GpuKernel implements Kernel<Target, Texture> {
  private readonly owner: GpuCompositor;
  private readonly gpu: Gpu;
  private readonly reader: LayerReader;
  private readonly rect: Rect;
  private readonly level: number;

  constructor(owner: GpuCompositor, gpu: Gpu, reader: LayerReader, rect: Rect, level: number) {
    this.owner = owner;
    this.gpu = gpu;
    this.reader = reader;
    this.rect = rect;
    this.level = level;
  }
  private get place() {
    const { x, y, width, height } = this.rect;
    return `${this.level}:${x}:${y}:${width}:${height}`;
  }
  private target() {
    // Not linear: these buffers are only ever read pixel by pixel.
    return this.gpu.acquire(this.rect.width, this.rect.height);
  }
  empty() {
    const t = this.target();
    this.gpu.clear(t);
    return t;
  }
  copy(b: Target) {
    const t = this.target();
    this.gpu.pass(COPY, { uTex: b.texture }, t);
    return t;
  }
  pixels(layer: PixelLayer) {
    const t = this.target();
    const texture = this.owner.texture(
      `${layer.id}:${this.place}`,
      sourceOf(layer),
      this.rect,
      4,
      () => this.reader.pixels(layer, this.level, this.rect),
    );
    this.gpu.pass(COPY, { uTex: texture }, t);
    return t;
  }
  mask(layer: Layer) {
    const mask = maskToDraw(layer);
    if (!mask) return null;
    const placing = layer.kind === "pixels" ? layer.placing : undefined;
    return this.owner.texture(`${layer.id}/mask:${this.place}`, placing ?? mask, this.rect, 1, () =>
      this.reader.mask(layer.id, mask, placing, this.level, this.rect),
    );
  }
  blend(dst: Target, src: Target, how: Step<Texture>) {
    const out = this.target();
    this.gpu.pass(
      BLEND,
      {
        uBack: dst.texture,
        uSource: src.texture,
        uMask: how.mask,
        uHasMask: how.mask ? 1 : 0,
        uOpacity: how.opacity,
        uInside: how.inside ? 1 : 0,
        uMode: codeOf(how.mode),
        uOrigin: [this.rect.x, this.rect.y],
      },
      out,
    );
    this.gpu.release(dst);
    this.gpu.release(src);
    return out;
  }
  adjust(dst: Target, adjust: Adjust, how: Step<Texture>) {
    const { recipe: r, table } = this.owner.recipeOf(adjust);
    const whole = how.mode === "normal" && how.opacity >= 1 && !how.mask;
    const out = this.target();
    this.gpu.pass(
      adjustShader(r),
      { ...r.uniforms, uTex: dst.texture, uTable: table, uWhole: whole ? 1 : 0 },
      out,
    );
    if (whole) {
      this.gpu.release(dst);
      return out;
    }
    return this.blend(dst, out, { ...how, inside: true });
  }
  mix(before: Target, after: Target, opacity: number, mask: Texture | null) {
    const out = this.target();
    this.gpu.pass(
      MIX,
      {
        uBack: before.texture,
        uSource: after.texture,
        uMask: mask,
        uHasMask: mask ? 1 : 0,
        uOpacity: opacity,
      },
      out,
    );
    this.gpu.release(before);
    this.gpu.release(after);
    return out;
  }
}

/** Names what a layer's pixels are made of. The same object while none of it changed. */
const sources = new WeakMap<
  object,
  { x: number; y: number; filters: unknown; placing: unknown; mask: unknown; name: object }
>();
function sourceOf(l: PixelLayer): object {
  const now = sources.get(l.surface);
  if (
    now &&
    now.x === l.x &&
    now.y === l.y &&
    now.filters === l.filters &&
    now.placing === l.placing &&
    now.mask === l.mask
  ) {
    return now.name;
  }
  const name = {};
  sources.set(l.surface, {
    x: l.x,
    y: l.y,
    filters: l.filters,
    placing: l.placing,
    mask: l.mask,
    name,
  });
  return name;
}
