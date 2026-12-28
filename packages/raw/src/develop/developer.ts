/**
 * Develops a RAW photo, in small tiles or as a small copy. What does not depend on settings that
 * people move all the time is kept, so that a slider needs only the last step.
 */
import type { RawPhoto, Rect } from "../photo.ts";
import { NEUTRAL, type Settings } from "../settings.ts";
import { binned } from "./bin.ts";
import { CameraColour, type OutputSpace, type Triple, WORK_LUMA } from "./colour.ts";
import { Demosaic, MARGIN, type Planes, planes } from "./demosaic.ts";
import { Lens } from "./lens.ts";
import { Look, shotMatrix } from "./look.ts";
import { Denoiser, measureNoise, NOISE_MARGIN, type Noise } from "./noise.ts";
import { Sensor } from "./sensor.ts";
import { SHARP_MARGIN, Sharpener } from "./sharpen.ts";
import { type Curve, followJpeg, Surroundings, USUAL } from "./tone.ts";
import { XTRANS_MARGIN, XTrans } from "./xtrans.ts";

/** A picture that can be asked for in parts: red, green, blue, opaque. */
export interface Developed {
  width: number;
  height: number;
  space: OutputSpace;
  read(rect: Rect): Uint8ClampedArray<ArrayBuffer>;
  /** The same with 16 bits a colour. */
  read16(rect: Rect): Uint16Array<ArrayBuffer>;
}
export interface Small {
  width: number;
  height: number;
  pixels: Uint8ClampedArray<ArrayBuffer>;
}

const TILE = 640;

export class Developer {
  readonly photo: RawPhoto;
  readonly colour: CameraColour;
  readonly noise: Noise;
  /** The light as the camera measured it. */
  readonly shot: { kelvin: number; tint: number };
  private readonly sensor: Sensor;
  private readonly shotLuma: Triple;
  private base: Curve | null = null;
  private around: Surroundings | null = null;
  private readonly sharpener = new Sharpener();
  private bayer: Demosaic | null = null;
  private crossed: XTrans | null = null;
  private readonly denoisers = new Map<number, Denoiser>();
  /** Small copies by what made them, the last used at the end. */
  private readonly kept = new Map<string, { p: Planes; w: number; h: number }>();
  private lens: { key: string; lens: Lens } | null = null;

  constructor(photo: RawPhoto) {
    this.photo = photo;
    this.sensor = new Sensor(photo);
    this.colour = new CameraColour(photo.colour);
    this.shot = this.colour.settingFor(this.sensor.balance);
    this.noise = measureNoise(photo, this.sensor.top);
    this.shotLuma = this.luma();
    this.base = USUAL.map(([x, y]) => [x - photo.baseline, y]);
  }

  private luma(): Triple {
    const m = shotMatrix(this.colour, this.sensor.balance);
    return [0, 1, 2].map((c) =>
      WORK_LUMA.reduce((sum, l, row) => sum + l * m[row * 3 + c]!, 0),
    ) as Triple;
  }

  /** Size of the finished picture, upright. */
  get size(): { width: number; height: number } {
    const { width, height } = this.photo.active;
    return this.turned ? { width: height, height: width } : { width, height };
  }
  private get turned(): boolean {
    return this.photo.orientation >= 5;
  }

  /** How much is taken away when nobody has said: more, the more noise there is. */
  automatic(): { noise: number; colourNoise: number } {
    // Noise against light at a tenth of a full sensor.
    const { shot, read } = this.noise;
    const share = Math.sqrt(shot * 0.1 + read) / 0.1;
    const f = Math.min(1, Math.max(0, (Math.log2(share) + 6.2) / 4));
    return { noise: Math.round(10 + 45 * f), colourNoise: Math.round(25 + 30 * f) };
  }
  private cleaning(s: Settings): [number, number] {
    const auto = this.automatic();
    return [(s.noise ?? auto.noise) / 100, (s.colourNoise ?? auto.colourNoise) / 100];
  }

  private lensFor(s: Settings): Lens {
    const key = `${s.distortion} ${s.shading}`;
    if (this.lens?.key !== key) {
      this.lens = { key, lens: new Lens(this.photo, s.distortion, s.shading) };
    }
    return this.lens.lens;
  }

  /** Noise put through the same steps as the picture tells what to expect. */
  private denoiser(by: number): Denoiser {
    const known = this.denoisers.get(by);
    if (known) return known;
    const { photo, sensor } = this;
    const made = new Denoiser(this.noise, (level, noise) => {
      const side = by === 0 ? 192 : 160 * by;
      const w = side - (side % 12);
      const small: RawPhoto = {
        ...photo,
        width: w,
        height: w,
        active: { x: 0, y: 0, width: w, height: w },
        samples: new Uint16Array(w * w * photo.planes),
        lens: null,
      };
      const dark = photo.black.values[0]!;
      const range = sensor.top - dark;
      small.black = { width: 1, height: 1, values: Float64Array.of(dark) };
      let seed = 1;
      const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return (seed + 0.5) / 4294967296;
      };
      for (let y = 0, i = 0; y < w; y++) {
        for (let x = 0; x < w; x++) {
          for (let p = 0; p < photo.planes; p++, i++) {
            const c = photo.planes === 3 ? p : sensor.colourAt(x, y);
            const light = level / sensor.balance[c]!;
            const spread = Math.sqrt(light * noise.shot + noise.read);
            const chance = Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
            small.samples[i] = Math.max(0, Math.round(dark + (light + spread * chance) * range));
          }
        }
      }
      const from = new Sensor(small, sensor);
      if (by > 0) return binned(from, by, false);
      const p = planes(w * w);
      this.three(from, { x: 0, y: 0, width: w, height: w }, p, false);
      return { p, w, h: w };
    });
    this.denoisers.set(by, made);
    return made;
  }

  /** Three colours a pixel for a part of the sensor. Its borders of `MARGIN` are not right. */
  private three(from: Sensor, rect: Rect, out: Planes, rebuild: boolean): void {
    if (from.photo.planes === 3) {
      from.colours(rect, out);
      from.highlights.colours(rect, [out.r, out.g, out.b], rebuild);
      return;
    }
    const cfa = new Float32Array(rect.width * rect.height);
    from.mosaic(rect, cfa);
    from.highlights.mosaic(rect, cfa, rebuild);
    const side = from.photo.mosaic?.width === 6 ? 6 : 2;
    const colours = Uint8Array.from({ length: side * side }, (_, i) =>
      from.colourAt(rect.x + (i % side), rect.y + Math.floor(i / side)),
    );
    if (!from.photo.mosaic) {
      out.r.set(cfa);
      out.g.set(cfa);
      out.b.set(cfa);
    } else if (side === 6) {
      this.crossed ??= new XTrans(1);
      this.crossed.run(cfa, rect.width, rect.height, colours, out);
    } else {
      this.bayer ??= new Demosaic();
      this.bayer.run(cfa, rect.width, rect.height, colours, out);
    }
  }

  /** Clean, even, balanced colours of the camera for a part of the picture as the sensor lay. */
  private whole(rect: Rect, s: Settings): Planes {
    const { active } = this.photo;
    const lens = this.lensFor(s);
    const [light, colour] = this.cleaning(s);
    const wide = grown(rect, s.sharpen > 0 ? SHARP_MARGIN : 0);
    const source = lens.bends ? lens.needs(wide) : wide;
    const seen = grown(source, light > 0 || colour > 0 ? NOISE_MARGIN : 0);
    const rough = grown(seen, XTRANS_MARGIN > MARGIN ? XTRANS_MARGIN : MARGIN);
    const big = planes(rough.width * rough.height);
    this.three(
      this.sensor,
      { ...rough, x: rough.x + active.x, y: rough.y + active.y },
      big,
      s.rebuild,
    );
    let now = cut(big, rough, seen);
    if (light > 0 || colour > 0) {
      this.denoiser(0).run(now, seen.width, seen.height, light, colour);
      now = cut(now, seen, source);
    }
    lens.light(now, source);
    if (lens.bends) {
      const to = planes(wide.width * wide.height);
      lens.move(now, source, to, wide);
      now = to;
    }
    if (s.sharpen > 0) {
      const { shot, read } = this.noise;
      // What is left of the noise after cleaning and mixing neighbours.
      const left = 0.35 * (1 - 0.7 * light) ** 2;
      this.sharpener.run(
        now,
        wide.width,
        wide.height,
        s.sharpen / 60,
        (v) => (v * shot + read) * left,
      );
      now = cut(now, wide, rect);
    }
    return now;
  }

  /** The whole picture, small: one pixel for `by` × `by`. */
  private small(s: Settings, by: number): { p: Planes; w: number; h: number } {
    const [light, colour] = this.cleaning(s);
    // Larger steps mix so many pixels that there is no blur left to take back.
    const sharp = by === 2 ? s.sharpen : 0;
    const key = [by, s.distortion, s.shading, s.rebuild, light, colour, sharp].join();
    const known = this.kept.get(key);
    if (known) {
      this.kept.delete(key);
      this.kept.set(key, known);
      return known;
    }
    const { p, w, h } = binned(this.sensor, by, s.rebuild);
    if (light > 0 || colour > 0) this.denoiser(by).run(p, w, h, light, colour);
    const lens = this.lensFor(s);
    const rect = { x: 0, y: 0, width: w, height: h };
    lens.light(p, rect, by);
    let out = p;
    if (lens.bends) {
      out = planes(w * h);
      lens.move(p, rect, out, rect, by);
    }
    if (sharp > 0) {
      const { shot, read } = this.noise;
      const left = 0.1 * (1 - 0.7 * light) ** 2;
      this.sharpener.run(out, w, h, sharp / 60, (v) => (v * shot + read) * left, 0.55);
    }
    const made = { p: out, w, h };
    // Large ones are for one export; keeping them would cost more memory than time.
    if (w * h > 3_000_000) return made;
    this.kept.set(key, made);
    for (const old of this.kept.keys()) {
      if (this.kept.size <= 3) break;
      this.kept.delete(old);
    }
    return made;
  }

  /** The light for which a place of the upright picture (0 to 1 both ways) is grey. */
  greyAt(u: number, v: number): { kelvin: number; tint: number } | null {
    const { p, w, h } = this.small(NEUTRAL, this.step(1200));
    const [uw, uh] = this.turned ? [h, w] : [w, h];
    const at = (n: number, size: number) => Math.min(size - 1, Math.max(0, Math.floor(n * size)));
    const lying = back(
      { x: at(u, uw), y: at(v, uh), width: 1, height: 1 },
      uw,
      uh,
      this.photo.orientation,
    );
    const sum: Triple = [0, 0, 0];
    for (let y = lying.y - 2; y <= lying.y + 2; y++) {
      for (let x = lying.x - 2; x <= lying.x + 2; x++) {
        const i = Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x));
        sum[0] += p.r[i]!;
        sum[1] += p.g[i]!;
        sum[2] += p.b[i]!;
      }
    }
    // Nothing can be learned from black, or from what is burnt out.
    if (Math.min(...sum) < 0.02 || Math.max(...sum) > 25 * 0.95) return null;
    const { balance } = this.sensor;
    return this.colour.settingFor(
      sum.map((s, c) => (balance[c]! * sum[1]) / s) as unknown as Triple,
    );
  }
  /** Half the size each way: every pixel of the result has seen all colours. Quick. */
  half(s: Settings, space: OutputSpace = "srgb"): Small {
    return this.copy(s, 2, space);
  }
  /** Which corrections the file has data for. */
  get corrects(): { distortion: boolean; shading: boolean } {
    const { bends, shades } = new Lens(this.photo, true, true);
    return { distortion: bends, shading: shades };
  }

  /** Sensor pixels in one pixel of a small copy whose long side is at most `side`. */
  step(side: number): number {
    const { width, height } = this.photo.active;
    return Math.max(2, Math.ceil(Math.max(width, height) / side));
  }

  /** The brightness of the camera's JPEG becomes the start for everything. `jpeg`: small, upright or not. */
  follow(jpeg: Small): boolean {
    const { p, w, h } = this.small(NEUTRAL, this.step(1200));
    const [a, b, c] = this.shotLuma;
    const light = new Float32Array(w * h);
    for (let i = 0; i < light.length; i++) light[i] = a * p.r[i]! + b * p.g[i]! + c * p.b[i]!;
    const shown = new Float32Array(jpeg.width * jpeg.height);
    for (let i = 0; i < shown.length; i++) {
      const k = i * 4;
      // As light, then stored again: the same mean that the sensor's side has.
      const v = [0.2126, 0.7152, 0.0722].reduce(
        (sum, f, q) => sum + f * (jpeg.pixels[k + q]! / 255) ** 2.2,
        0,
      );
      shown[i] = v ** (1 / 2.2);
    }
    const curve = followJpeg(light, shown);
    if (curve) this.base = curve;
    return curve !== null;
  }

  private surroundings(s: Settings): Surroundings | null {
    if (!s.highlights && !s.shadows) return null;
    if (!this.around) {
      // From settings that do not change, so that preview and export share it.
      const { p, w, h } = this.small({ ...NEUTRAL }, this.step(1000));
      const [a, b, c] = this.shotLuma;
      const stops = new Float32Array(w * h);
      for (let i = 0; i < stops.length; i++) {
        stops[i] = Math.log2(Math.max(1e-5, a * p.r[i]! + b * p.g[i]! + c * p.b[i]!));
      }
      this.around = new Surroundings(stops, w, h);
    }
    return this.around;
  }

  /** Settings that bring a dull or uneven photo nearer to what most people would choose. */
  auto(): Pick<Settings, "exposure" | "highlights" | "shadows"> {
    const small = this.preview({ ...NEUTRAL, sharpen: 0 }, 600);
    const counts = new Float64Array(256);
    for (let i = 0; i < small.pixels.length; i += 4) {
      const [r, g, b] = [small.pixels[i]!, small.pixels[i + 1]!, small.pixels[i + 2]!];
      counts[Math.round(0.25 * r + 0.65 * g + 0.1 * b)]!++;
    }
    const n = small.pixels.length / 4;
    const at = (share: number) => {
      let sum = 0;
      let v = 0;
      while (v < 255 && sum + counts[v]! < share * n) sum += counts[v++]!;
      return v / 255;
    };
    const [dark, middle, bright] = [at(0.05), at(0.5), at(0.98)];
    // Half the way to a middle grey: a night should stay a night.
    const wish = Math.log2(0.45 / Math.max(0.04, middle)) * 1.1;
    const room = Math.log2(0.98 / Math.max(0.2, bright)) * 2.2 + 0.4;
    const exposure = Math.round(Math.max(-1.5, Math.min(1.5, room, wish)) * 20) / 20;
    const over = Math.max(0, bright * 2 ** (exposure / 2.2) - 0.9);
    return {
      exposure,
      highlights: -Math.round(Math.min(80, over * 500)),
      shadows: Math.round(Math.min(60, Math.max(0, 0.13 - dark) * 400)),
    };
  }

  private look(s: Settings, space: OutputSpace): Look {
    const { balance } = this.sensor;
    return new Look(s, this.colour, balance, this.base, this.surroundings(s), space);
  }

  /** A small copy, upright. Quick when only light and colour have changed since the last. */
  preview(s: Settings, side: number, space: OutputSpace = "srgb"): Small {
    return this.copy(s, this.step(side), space);
  }
  private copy(s: Settings, by: number, space: OutputSpace): Small {
    const look = this.look(s, space);
    const { p, w, h } = this.small(s, by);
    const pixels = new Uint8ClampedArray(w * h * 4);
    look.run(p, w, h, { x: 0, y: 0, width: w, height: h }, pixels);
    return turn({ width: w, height: h, pixels }, this.photo.orientation);
  }

  /**
   * The finished picture, worked out as it is asked for. `side`: the longest side it may have;
   * without it, full size.
   */
  develop(s: Settings, space: OutputSpace = "srgb", side = Number.POSITIVE_INFINITY): Developed {
    const { width, height, turned } = { ...this.size, turned: this.turned };
    const scale = Math.min(1, side / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const look = this.look(s, space);
    const [lw, lh] = turned ? [h, w] : [w, h];
    const read = <T extends Uint8ClampedArray<ArrayBuffer> | Uint16Array<ArrayBuffer>>(
      rect: Rect,
      make: (n: number) => T,
    ): T => {
      const lying = back(rect, w, h, this.photo.orientation);
      const out = make(rect.width * rect.height * 4);
      const across = scale < 1 ? Math.max(32, Math.floor(TILE * scale)) : TILE;
      for (let y = lying.y; y < lying.y + lying.height; y += across) {
        for (let x = lying.x; x < lying.x + lying.width; x += across) {
          const t: Rect = {
            x,
            y,
            width: Math.min(across, lying.x + lying.width - x),
            height: Math.min(across, lying.y + lying.height - y),
          };
          const p = scale < 1 ? this.shrunk(t, lw, lh, s) : this.whole(t, s);
          const tile = make(t.width * t.height * 4);
          look.run(p, t.width, t.height, { x, y, width: lw, height: lh }, tile);
          place(tile, t, out, rect, w, h, this.photo.orientation);
        }
      }
      return out;
    };
    return {
      width: w,
      height: h,
      space,
      read: (rect) => read(rect, (n) => new Uint8ClampedArray(n)),
      read16: (rect) => read(rect, (n) => new Uint16Array(n)),
    };
  }

  /** Part of a smaller copy, from the full picture through a windowed sinc (Lanczos, two lobes). */
  private shrunk(rect: Rect, lw: number, lh: number, s: Settings): Planes {
    const { width, height } = this.photo.active;
    const xs = taps(rect.x, rect.width, width / lw);
    const ys = taps(rect.y, rect.height, height / lh);
    const source: Rect = { x: xs.from, y: ys.from, width: xs.span, height: ys.span };
    const p = this.whole(source, s);
    const out = planes(rect.width * rect.height);
    const half = new Float32Array(rect.width * source.height);
    for (const key of ["r", "g", "b"] as const) {
      const a = p[key];
      for (let y = 0; y < source.height; y++) {
        for (let x = 0; x < rect.width; x++) {
          let v = 0;
          const first = y * source.width + xs.start[x]!;
          for (let k = 0; k < xs.count; k++) v += a[first + k]! * xs.share[x * xs.count + k]!;
          half[y * rect.width + x] = v;
        }
      }
      const b = out[key];
      for (let y = 0; y < rect.height; y++) {
        for (let k = 0; k < ys.count; k++) {
          const share = ys.share[y * ys.count + k]!;
          const row = (ys.start[y]! + k) * rect.width;
          for (let x = 0; x < rect.width; x++) {
            b[y * rect.width + x] = b[y * rect.width + x]! + half[row + x]! * share;
          }
        }
      }
      for (let i = 0; i < b.length; i++) if (b[i]! < 0) b[i] = 0;
    }
    return out;
  }
}

const grown = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  width: r.width + 2 * by,
  height: r.height + 2 * by,
});

/** `inner` out of planes that cover `outer`. */
function cut(p: Planes, outer: Rect, inner: Rect): Planes {
  if (outer.width === inner.width && outer.height === inner.height) return p;
  const out = planes(inner.width * inner.height);
  for (const key of ["r", "g", "b"] as const) {
    for (let y = 0; y < inner.height; y++) {
      const at = (y + inner.y - outer.y) * outer.width + inner.x - outer.x;
      out[key].set(p[key].subarray(at, at + inner.width), y * inner.width);
    }
  }
  return out;
}

function taps(at: number, n: number, scale: number) {
  const reach = 2 * scale;
  const count = Math.ceil(reach * 2) + 1;
  const from = Math.floor((at + 0.5) * scale - reach);
  const start = new Int32Array(n);
  const share = new Float32Array(n * count);
  const sinc = (v: number) => (v === 0 ? 1 : Math.sin(Math.PI * v) / (Math.PI * v));
  for (let i = 0; i < n; i++) {
    const middle = (at + i + 0.5) * scale - 0.5;
    const first = Math.ceil(middle - reach);
    start[i] = first - from;
    let sum = 0;
    for (let k = 0; k < count; k++) {
      const d = Math.abs(first + k - middle) / scale;
      const v = d < 2 ? sinc(d) * sinc(d / 2) : 0;
      share[i * count + k] = v;
      sum += v;
    }
    for (let k = 0; k < count; k++) share[i * count + k] = share[i * count + k]! / sum;
  }
  return { from, span: start[n - 1]! + count, start, share, count };
}

/** Where a pixel of the lying picture is in the upright one; `w` and `h` are the upright size. */
function upright(x: number, y: number, w: number, h: number, o: number): [number, number] {
  switch (o) {
    case 2:
      return [w - 1 - x, y];
    case 3:
      return [w - 1 - x, h - 1 - y];
    case 4:
      return [x, h - 1 - y];
    case 5:
      return [y, x];
    case 6:
      return [w - 1 - y, x];
    case 7:
      return [w - 1 - y, h - 1 - x];
    case 8:
      return [y, h - 1 - x];
    default:
      return [x, y];
  }
}
function back(r: Rect, w: number, h: number, o: number): Rect {
  // The way back is the same turn, except for the two quarter turns, which swap.
  const other = o === 6 ? 8 : o === 8 ? 6 : o;
  const [lw, lh] = o >= 5 ? [h, w] : [w, h];
  const [x0, y0] = upright(r.x, r.y, lw, lh, other);
  const [x1, y1] = upright(r.x + r.width - 1, r.y + r.height - 1, lw, lh, other);
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x1 - x0) + 1,
    height: Math.abs(y1 - y0) + 1,
  };
}
function place(
  tile: Uint8ClampedArray | Uint16Array,
  t: Rect,
  out: Uint8ClampedArray | Uint16Array,
  rect: Rect,
  w: number,
  h: number,
  o: number,
): void {
  if (o === 1) {
    for (let y = 0; y < t.height; y++) {
      const at = ((t.y + y - rect.y) * rect.width + t.x - rect.x) * 4;
      out.set(tile.subarray(y * t.width * 4, (y + 1) * t.width * 4), at);
    }
    return;
  }
  for (let y = 0; y < t.height; y++) {
    for (let x = 0; x < t.width; x++) {
      const [ux, uy] = upright(t.x + x, t.y + y, w, h, o);
      const to = ((uy - rect.y) * rect.width + ux - rect.x) * 4;
      const from = (y * t.width + x) * 4;
      for (let k = 0; k < 4; k++) out[to + k] = tile[from + k]!;
    }
  }
}
export function turn(s: Small, o: number): Small {
  if (o === 1) return s;
  const [width, height] = o >= 5 ? [s.height, s.width] : [s.width, s.height];
  const pixels = new Uint8ClampedArray(s.pixels.length);
  const all = { x: 0, y: 0, width: s.width, height: s.height };
  place(s.pixels, all, pixels, { x: 0, y: 0, width, height }, width, height, o);
  return { width, height, pixels };
}
