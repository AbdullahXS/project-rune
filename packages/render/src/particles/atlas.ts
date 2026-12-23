import type { RuneDocument } from "@rune/document";
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, type Texture } from "three";
import { assetSize } from "../bounds.ts";
import { context2d, createCanvas } from "../canvas.ts";
import type { Gpu } from "../gpu/gpu.ts";
import type { AssetStore } from "../sources/assets.ts";

export const COLUMNS = 4;
const SMALLEST = 64;
const LARGEST = 1024;
/** Share of a cell left clear around its picture, so smaller copies of the atlas do not bleed. */
const BORDER = 1 / 16;
/** Atlases kept between frames: a few layers, at a few sizes each. */
const KEPT = 6;

export interface Atlas {
  texture: Texture;
  /** Width and height of each picture as shares of its longer side; zero when it is missing. */
  aspect: Float32Array;
  /** Cell, picture inside it, then width and height of the atlas, in texels. */
  cells: number[];
  bytes: number;
}

/** The pictures of a layer's particles in one texture, so all of them are one draw call. */
export class Atlases {
  private readonly cache = new Map<string, Atlas>();
  private readonly gpu: Gpu;
  private readonly assets: AssetStore;

  constructor(gpu: Gpu, assets: AssetStore) {
    this.gpu = gpu;
    this.assets = assets;
  }

  get bytes(): number {
    let sum = 0;
    for (const atlas of this.cache.values()) sum += atlas.bytes;
    return sum;
  }

  /** `need` is the longest side, in buffer pixels, a particle can be shown at. */
  get(doc: RuneDocument, assetIds: readonly string[], need: number): Atlas | null {
    const pictures = assetIds.map((id) => {
      const picture = this.assets.picture(doc, id) ?? this.assets.drawing(doc, id);
      return picture && { ...picture, size: assetSize(doc, id) };
    });
    if (!pictures.some(Boolean)) return null;
    // A bitmap holds no more detail than its own pixels; a drawing holds any.
    const useful = Math.max(
      ...pictures.map((p) =>
        !p ? 0 : "src" in p.image ? need : Math.min(need, p.image.width, p.image.height) || need,
      ),
    );
    const rows = Math.ceil(assetIds.length / COLUMNS);
    const columns = Math.min(COLUMNS, assetIds.length);
    const cell = Math.min(
      LARGEST,
      2 ** Math.ceil(Math.log2(Math.max(SMALLEST, useful / (1 - BORDER * 2)))),
    );
    const key = `${cell}|${pictures.map((p) => p?.key ?? "").join("|")}`;
    let atlas = this.cache.get(key);
    if (atlas) this.cache.delete(key);
    else {
      const width = cell * columns;
      const height = cell * rows;
      const inner = cell * (1 - BORDER * 2);
      const canvas = createCanvas(width, height);
      const ctx = context2d(canvas);
      ctx.imageSmoothingQuality = "high";
      const aspect = new Float32Array(32);
      for (const [i, p] of pictures.entries()) {
        if (!p) continue;
        const longest = Math.max(p.size.width, p.size.height);
        const [ax, ay] = [p.size.width / longest, p.size.height / longest];
        aspect.set([ax, ay], i * 2);
        const x = (i % COLUMNS) * cell + cell / 2;
        const y = Math.floor(i / COLUMNS) * cell + cell / 2;
        // Drawn at its own size under a transform: a drawing's strokes are measured in that size.
        const k = inner / longest;
        ctx.setTransform(k, 0, 0, k, x - (ax * inner) / 2, y - (ay * inner) / 2);
        ctx.drawImage(p.image, 0, 0, p.size.width, p.size.height);
      }
      const texture = new CanvasTexture(canvas as unknown as HTMLCanvasElement);
      texture.flipY = false;
      texture.premultiplyAlpha = true;
      texture.minFilter = LinearMipmapLinearFilter;
      texture.magFilter = LinearFilter;
      this.gpu.three.initTexture(texture);
      canvas.width = canvas.height = 0;
      this.gpu.handed(width * height * 4);
      atlas = {
        texture,
        aspect,
        cells: [cell, inner, width, height],
        // The smaller copies take a third more.
        bytes: Math.ceil((width * height * 4 * 4) / 3),
      };
    }
    this.cache.set(key, atlas);
    for (const [old, entry] of this.cache) {
      if (this.cache.size <= KEPT) break;
      entry.texture.dispose();
      this.cache.delete(old);
    }
    return atlas;
  }

  /** After a lost context the textures are already gone; `free` only for a living one. */
  reset(free: boolean) {
    if (free) for (const atlas of this.cache.values()) atlas.texture.dispose();
    this.cache.clear();
  }
}
