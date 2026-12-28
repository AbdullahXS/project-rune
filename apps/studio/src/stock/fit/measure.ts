/**
 * How a picture works in one frame, from its pixels alone (ADR-0033). No model is used: crop loss
 * is geometry, calm is the mean edge strength behind each text, readability is WCAG contrast
 * against the lightest and darkest parts behind it, colour is distance in OKLab.
 */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Rgb = [number, number, number];

export interface TextSpot {
  /** Where the text lies, as parts of the frame (0..1). */
  box: Box;
  colour: Rgb;
  /** WCAG: 3 for large text, else 4.5. */
  need: number;
}

export interface FrameSpec {
  width: number;
  height: number;
  /** Where the picture is held when it is cut, as parts of 1. */
  at: { x: number; y: number };
  texts: TextSpot[];
  /** The colours of the design. */
  colours: Rgb[];
}

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface Fit {
  /** Share of the picture that is cut away. */
  lost: number;
  /** 0 is flat behind the text, 1 is very busy. Absent without text or pixels. */
  busy?: number;
  /** False when some text could not be read. Absent without text or pixels. */
  readable?: boolean;
  /** How far the contrast falls short, 0..1. */
  shortfall?: number;
  /** 0 is the colours of the design, 1 is far from them. */
  colour?: number;
}

/** The part of a picture that shows when it fills a frame, as parts of the picture. */
export function cover(
  picture: { width: number; height: number },
  frame: { width: number; height: number },
  at = { x: 0.5, y: 0.5 },
): Box {
  const shape = picture.width / picture.height;
  const wanted = frame.width / frame.height;
  const width = shape > wanted ? wanted / shape : 1;
  const height = shape > wanted ? 1 : shape / wanted;
  return { x: (1 - width) * at.x, y: (1 - height) * at.y, width, height };
}

const linear = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => linear(i));

export const luminance = ([r, g, b]: Rgb) =>
  0.2126 * LINEAR[r]! + 0.7152 * LINEAR[g]! + 0.0722 * LINEAR[b]!;

export const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** Björn Ottosson's OKLab. */
export function oklab([r, g, b]: Rgb): Rgb {
  const [lr, lg, lb] = [LINEAR[r]!, LINEAR[g]!, LINEAR[b]!];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const apart = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Pixel bounds of a part (0..1) of the shown part of the picture. */
function region(pixels: Pixels, shown: Box, part: Box) {
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
  const x0 = clamp(Math.floor((shown.x + part.x * shown.width) * pixels.width), pixels.width - 1);
  const y0 = clamp(
    Math.floor((shown.y + part.y * shown.height) * pixels.height),
    pixels.height - 1,
  );
  const x1 = clamp(
    Math.ceil((shown.x + (part.x + part.width) * shown.width) * pixels.width),
    pixels.width,
  );
  const y1 = clamp(
    Math.ceil((shown.y + (part.y + part.height) * shown.height) * pixels.height),
    pixels.height,
  );
  return { x0, y0, x1: Math.max(x1, x0 + 1), y1: Math.max(y1, y0 + 1) };
}

/** Transparent places show the white of the page. */
function rgbAt({ data, width }: Pixels, x: number, y: number): Rgb {
  const i = (y * width + x) * 4;
  const a = data[i + 3]! / 255;
  const on = (v: number) => Math.round(v * a + 255 * (1 - a));
  return [on(data[i]!), on(data[i + 1]!), on(data[i + 2]!)];
}

/** Lightness and light of every pixel, once. */
function planes(pixels: Pixels) {
  const n = pixels.width * pixels.height;
  const light = new Float32Array(n);
  const lum = new Float32Array(n);
  for (let y = 0; y < pixels.height; y++) {
    for (let x = 0; x < pixels.width; x++) {
      const rgb = rgbAt(pixels, x, y);
      light[y * pixels.width + x] = oklab(rgb)[0];
      lum[y * pixels.width + x] = luminance(rgb);
    }
  }
  return { light, lum };
}

/** The few colours a picture is made of, with the share of each (k-means in OKLab). */
export function mainColours(pixels: Pixels, shown: Box, k = 5): { lab: Rgb; share: number }[] {
  const { x0, y0, x1, y1 } = region(pixels, shown, { x: 0, y: 0, width: 1, height: 1 });
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 1024)));
  const points: Rgb[] = [];
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) points.push(oklab(rgbAt(pixels, x, y)));
  }
  // Farthest-point start: the same picture always gives the same colours.
  const centres: Rgb[] = [points[0]!];
  const nearest = points.map((p) => apart(p, points[0]!));
  while (centres.length < Math.min(k, points.length)) {
    let far = 0;
    for (let i = 1; i < points.length; i++) if (nearest[i]! > nearest[far]!) far = i;
    if (nearest[far]! < 0.02) break;
    centres.push(points[far]!);
    points.forEach((p, i) => {
      nearest[i] = Math.min(nearest[i]!, apart(p, points[far]!));
    });
  }
  let counts: number[] = [];
  for (let round = 0; round < 6; round++) {
    const sums = centres.map(() => [0, 0, 0]);
    counts = centres.map(() => 0);
    for (const p of points) {
      let best = 0;
      for (let c = 1; c < centres.length; c++) {
        if (apart(p, centres[c]!) < apart(p, centres[best]!)) best = c;
      }
      counts[best]!++;
      for (let d = 0; d < 3; d++) sums[best]![d]! += p[d]!;
    }
    sums.forEach((sum, c) => {
      if (counts[c]) centres[c] = sum.map((v) => v / counts[c]!) as Rgb;
    });
  }
  return centres
    .map((lab, c) => ({ lab, share: counts[c]! / points.length }))
    .filter((c) => c.share > 0);
}

export function fitOf(
  frame: FrameSpec,
  size: { width: number; height: number },
  pixels: Pixels | null,
): Fit {
  const shown = cover(size, frame, frame.at);
  const lost = 1 - shown.width * shown.height;
  if (!pixels) return { lost };
  const out: Fit = { lost };
  if (frame.texts.length) {
    const { light, lum } = planes(pixels);
    const w = pixels.width;
    let busy = 0;
    let shortfall = 0;
    for (const text of frame.texts) {
      const { x0, y0, x1, y1 } = region(pixels, shown, text.box);
      let edges = 0;
      const behind: number[] = [];
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = y * w + x;
          behind.push(lum[i]!);
          const right = x + 1 < pixels.width ? light[i + 1]! : light[i]!;
          const down = y + 1 < pixels.height ? light[i + w]! : light[i]!;
          edges += Math.hypot(right - light[i]!, down - light[i]!);
        }
      }
      behind.sort((a, b) => a - b);
      const at = (q: number) => behind[Math.min(behind.length - 1, Math.floor(q * behind.length))]!;
      const ink = luminance(text.colour);
      // Darkest and lightest five per cent are set aside: a speck does not hide a word.
      let worst = Math.min(contrast(ink, at(0.05)), contrast(ink, at(0.95)));
      // A text lighter than some of what is behind it and darker than the rest meets itself.
      if (at(0.05) < ink && at(0.95) > ink) {
        const near = behind.filter((v) => contrast(ink, v) < text.need).length / behind.length;
        if (near > 0.05) worst = 1;
      }
      busy = Math.max(busy, Math.min(1, edges / behind.length / 0.12));
      shortfall = Math.max(shortfall, Math.max(0, (text.need - worst) / (text.need - 1)));
    }
    out.busy = busy;
    out.shortfall = shortfall;
    out.readable = shortfall === 0;
  }
  if (frame.colours.length) {
    const design = frame.colours.map(oklab);
    const far = mainColours(pixels, shown).reduce(
      (sum, c) => sum + c.share * Math.min(...design.map((d) => apart(c.lab, d))),
      0,
    );
    out.colour = Math.min(1, far / 0.35);
  }
  return out;
}

const WEIGHTS = { lost: 0.35, busy: 0.3, shortfall: 0.2, colour: 0.15 };
/** What a picture that was not read counts as, where a read one has a measure. */
const UNREAD = 0.5;

/**
 * Best first. Pictures with text that cannot be read come after all others; ones that could not be
 * read at all are ordered by their shape alone. Equal ones keep their order.
 */
export function order<T>(items: readonly T[], fit: (item: T) => Fit | undefined): T[] {
  const all = items.map((item, n) => ({ item, n, fit: fit(item) }));
  const has = (key: "busy" | "shortfall" | "colour") => all.some((a) => a.fit?.[key] !== undefined);
  const counted = { busy: has("busy"), shortfall: has("shortfall"), colour: has("colour") };
  const score = (f: Fit) =>
    WEIGHTS.lost * f.lost +
    (["busy", "shortfall", "colour"] as const).reduce(
      (sum, key) => sum + (counted[key] ? WEIGHTS[key] * (f[key] ?? UNREAD) : 0),
      0,
    );
  const tier = (f: Fit | undefined) => (!f ? 2 : f.readable === false ? 1 : 0);
  return all
    .sort(
      (a, b) =>
        tier(a.fit) - tier(b.fit) ||
        (a.fit && b.fit ? score(a.fit) - score(b.fit) : 0) ||
        a.n - b.n,
    )
    .map((a) => a.item);
}

/** The short reason under a picture, strongest first. Nothing for one that was not read. */
export function reason(f: Fit | undefined): string {
  if (!f || (f.busy === undefined && f.colour === undefined)) return "";
  if (f.readable === false) return "Text hard to read";
  const good = [
    f.lost < 0.03 && "No cropping",
    f.readable && "Text readable",
    f.busy !== undefined && f.busy < 0.2 && "Calm behind text",
    f.colour !== undefined && f.colour < 0.25 && "Colours match",
  ].filter(Boolean);
  return good.slice(0, 2).join(" · ");
}
