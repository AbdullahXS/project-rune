/** Frames to a sheet, and a sheet back to its frames. */
import type { Listed } from "./json.ts";
import { pack } from "./pack.ts";
import {
  blank,
  cut,
  enlarge,
  LIMITS,
  type Pixels,
  quarter,
  type Rect,
  sameAs,
  solid,
  stamp,
} from "./pixels.ts";

export interface Frame {
  name: string;
  /** Milliseconds. */
  duration: number;
  pixels: Pixels;
}
export interface SheetOptions {
  side: number;
  /** Free pixels between frames. */
  gap: number;
  /** Edge pixels repeated around each frame. */
  extrude: number;
  power: boolean;
  turn: boolean;
  /** Transparent borders are left out. */
  trim: boolean;
  /** Frames with the same pixels are stored once. */
  merge: boolean;
  /** Whole times larger. */
  scale: number;
}
export const SHEET: SheetOptions = {
  side: 4096,
  gap: 2,
  extrude: 0,
  power: false,
  turn: false,
  trim: true,
  merge: true,
  scale: 1,
};
export interface MadeSheet {
  pixels: Pixels;
  frames: Listed[];
  /** Share of the sheet that frames cover, borders included. */
  filled: number;
}

/** Null when the frames do not fit. */
export function makeSheet(frames: readonly Frame[], options: SheetOptions): MadeSheet | null {
  const { gap, extrude, scale } = options;
  const all = frames.map((f) => enlarge(f.pixels, scale));
  const boxes = all.map((p): Rect => {
    const whole = { x: 0, y: 0, w: p.width, h: p.height };
    // An empty frame keeps one pixel, so that it still has a place.
    return options.trim ? (solid(p) ?? { x: 0, y: 0, w: 1, h: 1 }) : whole;
  });
  const parts = all.map((p, i) => {
    const box = boxes[i] as Rect;
    return box.w === p.width && box.h === p.height ? p : cut(p, box);
  });
  const twins = options.merge ? sameAs(parts) : parts.map((_, i) => i);
  const real = twins.flatMap((t, i) => (t === i ? [i] : []));
  // The gap to the right and below belongs to each frame; the sheet does without the last one.
  const more = 2 * extrude + gap;
  const placed = pack(
    real.map((i) => ({
      w: (parts[i] as Pixels).width + more,
      h: (parts[i] as Pixels).height + more,
    })),
    { side: options.side + (options.power ? 0 : gap), power: options.power, turn: options.turn },
  );
  if (!placed) return null;
  const spare = options.power || real.length === 0 ? 0 : gap;
  const pixels = blank(placed.width - spare, placed.height - spare);
  let covered = 0;
  const at = new Map<number, Placed>();
  type Placed = (typeof placed.rects)[number];
  real.forEach((i, k) => {
    const r = placed.rects[k] as Placed;
    const part = parts[i] as Pixels;
    covered += (part.width + 2 * extrude) * (part.height + 2 * extrude);
    at.set(i, r);
    stamp(pixels, r.turned ? quarter(part) : part, r.x + extrude, r.y + extrude, extrude);
  });
  return {
    pixels,
    filled: covered / (pixels.width * pixels.height),
    frames: frames.map((f, i): Listed => {
      const r = at.get(twins[i] as number) as Placed;
      const box = boxes[i] as Rect;
      const { width, height } = all[i] as Pixels;
      return {
        name: f.name,
        duration: f.duration,
        rect: { x: r.x + extrude, y: r.y + extrude, w: box.w, h: box.h },
        turned: r.turned,
        inside: { x: box.x, y: box.y },
        size: { w: width, h: height },
      };
    }),
  };
}

/** The frames a description lists, at their full size. Places outside the picture are refused. */
export function takeFrames(sheet: Pixels, list: readonly Listed[]): Frame[] {
  let total = 0;
  return list.map((f) => {
    const { rect, inside, size, turned } = f;
    const [w, h] = turned ? [rect.h, rect.w] : [rect.w, rect.h];
    if (rect.x + w > sheet.width || rect.y + h > sheet.height) {
      throw new Error(`"${f.name}" lies outside the picture.`);
    }
    total += size.w * size.h;
    if (total > LIMITS.pixels) throw new Error("The frames are too large together.");
    const part = cut(sheet, { x: rect.x, y: rect.y, w, h });
    const upright = turned ? quarter(part, true) : part;
    let pixels = upright;
    if (size.w !== rect.w || size.h !== rect.h) {
      pixels = blank(size.w, size.h);
      stamp(pixels, upright, inside.x, inside.y);
    }
    return { name: f.name, duration: f.duration, pixels };
  });
}

/** Animations by name: "walk 1, walk 2, jump 1" are two. Only neighbours form one. */
export function animations(names: readonly string[]): { name: string; from: number; to: number }[] {
  const out: { name: string; from: number; to: number }[] = [];
  names.forEach((full, i) => {
    const bare = full.replace(/\.(png|webp|gif|jpe?g|avif)$/i, "");
    const name = bare.replace(/[\s_.#(-]*\d+\)?$/, "").trim() || "all";
    const last = out.at(-1);
    if (last?.name === name) last.to = i;
    else out.push({ name, from: i, to: i });
  });
  return out;
}
