/**
 * What surfaces show: pictures, drawings and live compositions, turned into mipmapped textures with
 * v running upwards as on every mesh. Colour is kept premultiplied and linear; data maps are filled
 * with their harmless value where the picture is see-through.
 */
import type { RuneDocument } from "@rune/document";
import type { Frame, FrameTexture } from "@rune/motion";
import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
  WebGLRenderTarget,
} from "three";
import { context2d, createCanvas } from "../canvas.ts";
import { COLOR } from "../gpu/glsl.ts";
import type { Gpu, Target } from "../gpu/gpu.ts";
import type { AssetStore } from "../sources/assets.ts";

export type MapUse = "color" | "normal" | "value" | "mask";
/** Compositions as pictures on surfaces. */
export interface FramePictures {
  /** Draws one into a buffer the caller releases. */
  draw(frame: Frame, width: number, height: number, scale: number): Target;
  /** Which of the files it shows have been loaded: when more have, it looks different. */
  loaded(frame: Frame): string;
  /** The picture just drawn is not final yet: smoke still being worked out. */
  unfinished(): boolean;
}

const CONVERT = `
uniform sampler2D uTex;
uniform int uMode;
out vec4 o;
${COLOR}
void main() {
  ivec2 size = textureSize(uTex, 0);
  vec4 c = texelFetch(uTex, ivec2(gl_FragCoord.x, float(size.y) - gl_FragCoord.y), 0);
  vec3 s = straight(c);
  if (uMode == 0) o = vec4(toLinear(s) * c.a, c.a);
  else if (uMode == 1) o = vec4(mix(vec3(0.5, 0.5, 1.0), s, c.a), 1.0);
  else if (uMode == 2) o = vec4(mix(vec3(1.0), s, c.a), 1.0);
  else o = vec4(vec3(luma(c.rgb)), 1.0);
}`;

const MODES: Record<MapUse, number> = { color: 0, normal: 1, value: 2, mask: 3 };
/** Longest side a drawing is rasterised at. */
const DRAWING = 2048;

interface Entry {
  target: WebGLRenderTarget;
  used: number;
  /** Shown once, then drawn again under another name. */
  unfinished: boolean;
  key: string;
}

export class Maps {
  private readonly entries = new Map<string, Entry>();
  private frame = 0;

  private readonly gpu: Gpu;
  private readonly assets: AssetStore;

  constructor(gpu: Gpu, assets: AssetStore) {
    this.gpu = gpu;
    this.assets = assets;
  }

  get bytes() {
    let sum = 0;
    for (const { target } of this.entries.values()) sum += (target.width * target.height * 16) / 3;
    return Math.round(sum);
  }

  /** The texture and the key that tells whether it changed; null when it is not loaded. */
  get(
    doc: RuneDocument,
    map: FrameTexture,
    use: MapUse,
    scale: number,
    pictures: FramePictures,
  ): { key: string; texture: Texture } | null {
    const source = this.source(doc, map.source, scale, pictures);
    if (!source) return null;
    const transform = `${map.repeat}|${map.offset}|${map.rotation}`;
    const key = `${use}|${transform}|${source.key}`;
    let entry = this.entries.get(key);
    if (entry?.unfinished && entry.used !== this.frame) {
      entry.target.dispose();
      entry = undefined;
    }
    if (!entry) {
      const made = source.make();
      const target = this.convert(made.picture, use);
      made.done();
      const { texture } = target;
      texture.repeat.set(...map.repeat);
      texture.offset.set(...map.offset);
      texture.center.set(0.5, 0.5);
      texture.rotation = (map.rotation * Math.PI) / 180;
      entry = {
        target,
        used: this.frame,
        unfinished: made.unfinished,
        key: made.unfinished ? `${key}|${this.frame}` : key,
      };
      this.entries.set(key, entry);
    }
    entry.used = this.frame;
    return { key: entry.key, texture: entry.target.texture };
  }

  private source(
    doc: RuneDocument,
    source: FrameTexture["source"],
    scale: number,
    pictures: FramePictures,
  ) {
    const max = this.gpu.limits.maxSize;
    if (source.kind === "comp") {
      const { frame } = source;
      const k = Math.min(Math.max(1, scale), max / frame.width, max / frame.height);
      const width = Math.max(1, Math.round(frame.width * k));
      const height = Math.max(1, Math.round(frame.height * k));
      // Only effects look at the clock; without them an unchanged picture stays.
      const clock = frame.layers.some((l) => l.effects.length) ? frame.time.toFixed(4) : "";
      return {
        key: `c:${width}x${height}:${clock}:${frame.background}:${pictures.loaded(frame)}:${JSON.stringify(frame.layers)}`,
        make: () => {
          const picture = pictures.draw(frame, width, height, k);
          return {
            picture: picture.texture,
            unfinished: pictures.unfinished(),
            done: () => this.gpu.release(picture),
          };
        },
      };
    }
    const bitmap = this.assets.picture(doc, source.assetId);
    const drawing = bitmap ? null : this.assets.drawing(doc, source.assetId);
    const found = bitmap ?? drawing;
    if (!found) return null;
    const asset = doc.assets[source.assetId];
    let width = bitmap?.image.width ?? 0;
    let height = bitmap?.image.height ?? 0;
    if (asset?.kind === "vector") {
      const [, , w, h] = asset.viewBox;
      const k = DRAWING / Math.max(w, h);
      width = w * k;
      height = h * k;
    }
    const k = Math.min(1, max / width, max / height);
    width = Math.max(1, Math.round(width * k));
    height = Math.max(1, Math.round(height * k));
    return {
      key: `a:${found.key}`,
      make: () => {
        const canvas = createCanvas(width, height);
        const ctx = context2d(canvas);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(found.image, 0, 0, width, height);
        const picture = new CanvasTexture(canvas as unknown as HTMLCanvasElement);
        picture.flipY = false;
        picture.premultiplyAlpha = true;
        picture.generateMipmaps = false;
        picture.minFilter = LinearFilter;
        return { picture, unfinished: false, done: () => picture.dispose() };
      },
    };
  }

  private convert(picture: Texture, use: MapUse): WebGLRenderTarget {
    const image = picture.image as { width: number; height: number };
    const { width, height } = image;
    const target = new WebGLRenderTarget(width, height, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      wrapS: RepeatWrapping,
      wrapT: RepeatWrapping,
      anisotropy: this.gpu.three.capabilities.getMaxAnisotropy(),
      ...(use === "color" && { colorSpace: SRGBColorSpace }),
    });
    const out: Target = { target, texture: target.texture, width, height, kind: "color" };
    this.gpu.pass(CONVERT, { uTex: picture, uMode: MODES[use] }, out);
    return target;
  }

  endFrame() {
    for (const [key, entry] of this.entries) {
      if (this.frame - entry.used < 3) continue;
      entry.target.dispose();
      this.entries.delete(key);
    }
    this.frame++;
  }

  clear() {
    for (const { target } of this.entries.values()) target.dispose();
    this.entries.clear();
  }
}
