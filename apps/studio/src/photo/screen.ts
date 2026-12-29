/**
 * Draws the part of the picture that is looked at, in the worker. It keeps a buffer of that part at
 * a fitting size, redraws only what changed, a few milliseconds at a time, and lays the buffer on
 * the screen after each stretch. So moving around never waits, and a large change shows roughly at
 * once and gets sharp from the middle outwards.
 */
import {
  intersect,
  isEmpty,
  type LayerReader,
  type Picture,
  type Rect,
  renderCpu,
  type Space,
  TILE,
} from "@rune/raster";
import type { GpuCompositor } from "@rune/raster/gpu";
import type { Shown } from "./protocol.ts";

const SLICE = 12;
const LARGE = 400_000;
/** Shown beyond the edges, so that a small move has something to show. */
const MARGIN = 96;

export interface Source {
  picture: Picture;
  reader: LayerReader;
  /** Tiles change in place while a stroke is drawn; copies on the graphics chip would not notice. */
  live: boolean;
}

export class Screen {
  /** What the pixels of the open picture mean. */
  private space: Space = "srgb";
  private canvas: OffscreenCanvas | null = null;
  private ctx: OffscreenCanvasRenderingContext2D | null = null;
  private view: Shown | null = null;
  private buffer: OffscreenCanvas | null = null;
  private level = 0;
  private area: Rect = { x: 0, y: 0, width: 0, height: 0 };
  /** What is out of date, by tile of the buffer. */
  private readonly dirty = new Map<string, Rect>();
  private gpu: GpuCompositor | null = null;
  private loading = false;
  private slow = 0;
  private waiting = false;
  private readonly turn = new MessageChannel();
  private readonly source: () => Source | null;
  private readonly settled: () => void;

  constructor(source: () => Source | null, settled: () => void) {
    this.source = source;
    this.settled = settled;
    this.turn.port1.onmessage = () => {
      this.waiting = false;
      this.work();
    };
  }

  get drawnBy(): string {
    return this.gpu?.device || "Processor";
  }
  get done(): boolean {
    return this.dirty.size === 0;
  }
  /** What the buffer covers: a rectangle in pixels of `2 ** level`. */
  get covers(): { area: Rect; level: number } {
    return { area: this.area, level: this.level };
  }

  attach(canvas: OffscreenCanvas): void {
    this.canvas = canvas;
    this.blit();
  }

  /** Said before the first picture is shown: a canvas keeps the space it was first drawn in. */
  holds(space: Space): void {
    if (this.space === space) return;
    this.space = space;
    this.buffer = null;
    this.gpu?.dispose();
    this.gpu = null;
    this.loading = false;
  }

  show(view: Shown): void {
    this.view = view;
    const { canvas } = this;
    const width = Math.max(1, Math.round(view.width * view.ratio));
    const height = Math.max(1, Math.round(view.height * view.ratio));
    if (canvas && (canvas.width !== width || canvas.height !== height)) {
      canvas.width = width;
      canvas.height = height;
    }
    this.fit();
    this.blit();
    this.soon();
  }

  /** `rects` in picture pixels; null: everywhere. */
  changed(rects: readonly Rect[] | null): void {
    if (!this.source()) return;
    if (!rects) this.fit();
    const k = 2 ** this.level;
    for (const r of rects ?? [null]) {
      const at = r
        ? {
            x: Math.floor(r.x / k),
            y: Math.floor(r.y / k),
            width: Math.ceil((r.x + r.width) / k) - Math.floor(r.x / k),
            height: Math.ceil((r.y + r.height) / k) - Math.floor(r.y / k),
          }
        : this.area;
      this.mark(at);
    }
    this.soon();
  }

  private frame(p: Picture): Rect {
    const k = 2 ** this.level;
    return { x: 0, y: 0, width: Math.ceil(p.width / k), height: Math.ceil(p.height / k) };
  }

  /** Makes the buffer cover the view, keeping what it already has. */
  private fit(): void {
    const view = this.view;
    const picture = this.source()?.picture;
    if (!view || !picture) return;
    const zoom = view.zoom * view.ratio;
    // A little coarser than the screen is still sharp and half the work.
    this.level = Math.max(0, Math.floor(Math.log2(1 / zoom) + 0.2));
    const k = view.zoom * 2 ** this.level;
    const pad = MARGIN / k;
    const down = (v: number) => Math.floor(v / TILE) * TILE;
    const up = (v: number) => Math.ceil(v / TILE) * TILE;
    const seen = { x: -view.x / k, y: -view.y / k, width: view.width / k, height: view.height / k };
    const frame = this.frame(picture);
    const need = intersect(
      {
        x: Math.floor(seen.x),
        y: Math.floor(seen.y),
        width: Math.ceil(seen.width) + 1,
        height: Math.ceil(seen.height) + 1,
      },
      frame,
    );
    const had = { area: this.area, level: this.had, buffer: this.buffer };
    const inside =
      had.buffer &&
      had.level === this.level &&
      need.x >= had.area.x &&
      need.y >= had.area.y &&
      need.x + need.width <= had.area.x + had.area.width &&
      need.y + need.height <= had.area.y + had.area.height;
    if (inside && this.sized === `${picture.width}:${picture.height}`) return;
    this.sized = `${picture.width}:${picture.height}`;
    this.had = this.level;
    const x = down(seen.x - pad);
    const y = down(seen.y - pad);
    this.area = intersect(
      {
        x,
        y,
        width: up(seen.x + seen.width + pad) - x,
        height: up(seen.y + seen.height + pad) - y,
      },
      frame,
    );
    this.dirty.clear();
    if (isEmpty(this.area)) {
      this.buffer = null;
      return;
    }
    this.buffer = new OffscreenCanvas(this.area.width, this.area.height);
    const ctx = this.pen();
    if (had.buffer) {
      // What was there, larger or smaller, until the new pixels are ready.
      const s = 2 ** (had.level - this.level);
      ctx.drawImage(
        had.buffer,
        had.area.x * s - this.area.x,
        had.area.y * s - this.area.y,
        had.area.width * s,
        had.area.height * s,
      );
    }
    const keep = had.buffer && had.level === this.level ? had.area : null;
    this.mark(this.area, keep);
  }
  private had = -1;
  private sized = "";

  private pen(): OffscreenCanvasRenderingContext2D {
    const ctx = this.buffer?.getContext("2d", { colorSpace: this.space });
    if (!ctx) throw new Error("No 2d context");
    return ctx;
  }

  private mark(rect: Rect, except: Rect | null = null): void {
    const r = intersect(rect, this.area);
    if (isEmpty(r)) return;
    for (let ty = Math.floor(r.y / TILE); ty * TILE < r.y + r.height; ty++) {
      for (let tx = Math.floor(r.x / TILE); tx * TILE < r.x + r.width; tx++) {
        const tile = intersect({ x: tx * TILE, y: ty * TILE, width: TILE, height: TILE }, r);
        if (except && this.held.has(`${tx}:${ty}`) && isSame(intersect(tile, except), tile))
          continue;
        const key = `${tx}:${ty}`;
        const old = this.dirty.get(key);
        this.dirty.set(key, old ? around(old, tile) : tile);
        this.held.delete(key);
      }
    }
  }
  /** Tiles that were drawn at the present size. */
  private readonly held = new Set<string>();

  private soon(): void {
    if (this.waiting) return;
    this.waiting = true;
    this.turn.port2.postMessage(0);
  }

  private work(): void {
    const from = this.source();
    if (!from || !this.buffer || !this.dirty.size) return;
    const start = performance.now();
    let bounds: Rect | null = null;
    let size = 0;
    for (const r of this.dirty.values()) {
      bounds = bounds ? around(bounds, r) : r;
      size += r.width * r.height;
    }
    const all = bounds as Rect;
    if (size > LARGE && this.chip(from, all)) {
      this.finish(true);
      return;
    }
    if (size > LARGE) this.rough(from, all);
    const middle = { x: all.x + all.width / 2, y: all.y + all.height / 2 };
    const list = [...this.dirty].sort(([, a], [, b]) => far(a, middle) - far(b, middle));
    const ctx = this.pen();
    for (const [key, r] of list) {
      const px = renderCpu(from.picture, from.reader, r, this.level);
      ctx.putImageData(
        new ImageData(px as Uint8ClampedArray<ArrayBuffer>, r.width, r.height, {
          colorSpace: this.space,
        }),
        r.x - this.area.x,
        r.y - this.area.y,
      );
      this.dirty.delete(key);
      this.held.add(key);
      if (performance.now() - start > SLICE) break;
    }
    this.finish(this.dirty.size === 0);
  }
  private finish(done: boolean): void {
    this.blit();
    if (done) {
      this.roughed = null;
      this.settled();
    } else this.soon();
  }

  /** The picture this rough version was made of, so it is made only once. */
  private roughed: Picture | null = null;
  private rough(from: Source, r: Rect): void {
    if (this.roughed === from.picture) return;
    this.roughed = from.picture;
    const k = 4;
    const small = {
      x: Math.floor(r.x / k),
      y: Math.floor(r.y / k),
      width: Math.ceil((r.x + r.width) / k) - Math.floor(r.x / k),
      height: Math.ceil((r.y + r.height) / k) - Math.floor(r.y / k),
    };
    const px = renderCpu(from.picture, from.reader, small, this.level + 2);
    const canvas = new OffscreenCanvas(small.width, small.height);
    canvas.getContext("2d", { colorSpace: this.space })?.putImageData(
      new ImageData(px as Uint8ClampedArray<ArrayBuffer>, small.width, small.height, {
        colorSpace: this.space,
      }),
      0,
      0,
    );
    const ctx = this.pen();
    ctx.save();
    ctx.beginPath();
    for (const d of this.dirty.values())
      ctx.rect(d.x - this.area.x, d.y - this.area.y, d.width, d.height);
    ctx.clip();
    ctx.clearRect(0, 0, this.area.width, this.area.height);
    ctx.drawImage(
      canvas,
      small.x * k - this.area.x,
      small.y * k - this.area.y,
      small.width * k,
      small.height * k,
    );
    ctx.restore();
  }

  /** Large redraws of several layers go to the graphics chip, if there is one that is quick. */
  private chip(from: Source, r: Rect): boolean {
    const layers = Object.values(from.picture.layers).filter((l) => l.visible);
    if (from.live || layers.length < 2 || this.slow > 2) return false;
    if (!this.gpu) {
      if (!this.loading) {
        this.loading = true;
        void import("@rune/raster/gpu")
          .then(({ GpuCompositor }) => {
            this.gpu = new GpuCompositor(this.space);
          })
          .catch(() => {
            // None here: the processor does the same work.
          });
      }
      return false;
    }
    if (this.gpu.lost) {
      this.gpu = null;
      this.loading = false;
      return false;
    }
    if (Math.max(r.width, r.height) > this.gpu.maxSize) return false;
    try {
      const start = performance.now();
      const made = this.gpu.render(from.picture, from.reader, r, this.level);
      const ctx = this.pen();
      ctx.clearRect(r.x - this.area.x, r.y - this.area.y, r.width, r.height);
      ctx.drawImage(made, r.x - this.area.x, r.y - this.area.y);
      made.close();
      for (const key of this.dirty.keys()) this.held.add(key);
      this.dirty.clear();
      const pace = (performance.now() - start) / ((r.width * r.height) / 1e6);
      this.slow = pace > 250 ? this.slow + 1 : 0;
      return true;
    } catch {
      this.gpu.dispose();
      this.gpu = null;
      this.slow = 9;
      return false;
    }
  }

  private blit(): void {
    const { view } = this;
    const picture = this.source()?.picture;
    if (picture) this.ctx ??= this.canvas?.getContext("2d", { colorSpace: this.space }) ?? null;
    const { ctx } = this;
    if (!ctx || !view) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    if (!picture) return;
    const z = view.zoom * view.ratio;
    const [x, y] = [Math.round(view.x * view.ratio), Math.round(view.y * view.ratio)];
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, picture.width * z, picture.height * z);
    ctx.clip();
    ctx.fillStyle = this.checks(ctx, view.ratio);
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    if (this.buffer) {
      const s = z * 2 ** this.level;
      // Seen from close by, pixels are meant to be seen.
      ctx.imageSmoothingEnabled = s < 2;
      ctx.imageSmoothingQuality = "medium";
      ctx.drawImage(
        this.buffer,
        x + this.area.x * s,
        y + this.area.y * s,
        this.area.width * s,
        this.area.height * s,
      );
    }
    ctx.restore();
  }
  private pattern: CanvasPattern | null = null;
  private checks(ctx: OffscreenCanvasRenderingContext2D, ratio: number): CanvasPattern | string {
    if (this.pattern) return this.pattern;
    const s = Math.round(8 * ratio);
    const tile = new OffscreenCanvas(s * 2, s * 2);
    const t = tile.getContext("2d");
    if (!t) return "#ffffff";
    t.fillStyle = "#ffffff";
    t.fillRect(0, 0, s * 2, s * 2);
    t.fillStyle = "#d9d9d9";
    t.fillRect(0, 0, s, s);
    t.fillRect(s, s, s, s);
    this.pattern = ctx.createPattern(tile, "repeat");
    return this.pattern ?? "#ffffff";
  }
}

const around = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
};
const isSame = (a: Rect, b: Rect) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
const far = (r: Rect, p: { x: number; y: number }) =>
  Math.hypot(r.x + r.width / 2 - p.x, r.y + r.height / 2 - p.y);
