import { z } from "zod";

/**
 * How the camera of a piece of footage moved, kept once with the file, and how much of that each
 * clip takes back. Times are seconds inside the file, so trimming, cutting and speed leave it right.
 */
/** What each setting may be. */
export const STABILISE_LIMITS = {
  strength: [0, 1],
  smoothness: [0.1, 10],
  zoom: [1, 2],
} as const;

/** Entries a path may have. */
export const MOST_CAMERA_STEPS = 40000;

/** Movement added up since the first entry: pixels, radians, natural logarithm of size. */
export interface CameraMovement {
  /** Second of the file of the first entry, and seconds between entries. */
  from: number;
  step: number;
  x: ArrayLike<number>;
  y: ArrayLike<number>;
  angle: ArrayLike<number>;
  scale: ArrayLike<number>;
}

/**
 * Steps in one pixel, radian or logarithm of size. Rounding moves a corner of an HD picture by no
 * more than a hundredth of a pixel.
 */
const STEPS = { x: 100, y: 100, angle: 1e5, scale: 1e5 } as const;
const LISTS = ["x", "y", "angle", "scale"] as const;

/**
 * A list is kept as the change from each entry to the next, in whole steps. A letter carries five
 * bits, the lowest first; those from the second half of the alphabet say that more follow.
 */
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const VALUES = new Uint8Array(128);
for (let i = 0; i < 64; i++) VALUES[LETTERS.charCodeAt(i)] = i;
/** Letters of the longest number: from one end of what a path may hold to the other. */
const LONGEST = 9;

function packList(values: ArrayLike<number>, steps: number): string {
  let out = "";
  let last = 0;
  for (let i = 0; i < values.length; i++) {
    const now = Math.round((values[i] as number) * steps);
    // The sign goes into the lowest bit.
    let left = now < last ? (last - now) * 2 - 1 : (now - last) * 2;
    last = now;
    while (left > 31) {
      out += LETTERS[32 + (left % 32)];
      left = Math.floor(left / 32);
    }
    out += LETTERS[left];
  }
  return out;
}

/** How many numbers a list has, or null when it is damaged. */
function countList(text: string): number | null {
  let count = 0;
  let letters = 0;
  for (let i = 0; i < text.length; i++) {
    if (++letters > LONGEST) return null;
    if ((VALUES[text.charCodeAt(i)] as number) > 31) continue;
    count++;
    letters = 0;
  }
  return letters === 0 ? count : null;
}

function unpackList(text: string, steps: number): Float64Array {
  const out = new Float64Array(countList(text) ?? 0);
  let [n, sum, value, unit] = [0, 0, 0, 1];
  for (let i = 0; i < text.length && n < out.length; i++) {
    const letter = VALUES[text.charCodeAt(i)] as number;
    value += (letter % 32) * unit;
    unit *= 32;
    if (letter > 31) continue;
    sum += value % 2 ? -(value + 1) / 2 : value / 2;
    out[n++] = sum / steps;
    value = 0;
    unit = 1;
  }
  return out;
}

const list = z
  .string()
  .min(2)
  .max(MOST_CAMERA_STEPS * LONGEST)
  .regex(/^[A-Za-z0-9+/]+$/);

/**
 * A stretch of a file's camera path, in the file's own pixels. The size it was measured at is that
 * of the asset it belongs to; it ends with its last entry.
 */
export const CameraPathSchema = z
  .strictObject({
    from: z.number().min(0).max(360000),
    step: z.number().min(0.001).max(2),
    x: list,
    y: list,
    angle: list,
    scale: list,
  })
  .refine(
    (path) => {
      const counts = LISTS.map((k) => countList(path[k]));
      const [first] = counts;
      return (
        typeof first === "number" &&
        first >= 2 &&
        first <= MOST_CAMERA_STEPS &&
        counts.every((n) => n === first)
      );
    },
    { message: "The camera path is damaged" },
  );
export type CameraPath = z.infer<typeof CameraPathSchema>;

export const CameraPathIdSchema = z.string().regex(/^f_[A-Za-z0-9]{6,32}$/);

export function packCameraPath(path: CameraMovement): CameraPath {
  const [x, y, angle, scale] = LISTS.map((k) => packList(path[k], STEPS[k])) as [
    string,
    string,
    string,
    string,
  ];
  return { from: path.from, step: path.step, x, y, angle, scale };
}

export function unpackCameraPath(path: CameraPath) {
  const [x, y, angle, scale] = LISTS.map((k) => unpackList(path[k], STEPS[k])) as [
    Float64Array,
    Float64Array,
    Float64Array,
    Float64Array,
  ];
  return { from: path.from, step: path.step, x, y, angle, scale };
}

const setting = ([least, most]: readonly [number, number]) => z.number().min(least).max(most);

const settings = {
  /** 0 leaves the picture as filmed, 1 moves it along the smooth path only. */
  strength: setting(STABILISE_LIMITS.strength),
  /** Seconds of camera movement that are evened out. */
  smoothness: setting(STABILISE_LIMITS.smoothness),
  /** The most the picture may be enlarged to hide its edges. */
  zoom: setting(STABILISE_LIMITS.zoom),
};
export const StabiliseSchema = z.strictObject({
  ...settings,
  /**
   * The path of its footage it goes by. The smooth path and the one enlargement come from all of
   * it, not from what the clip shows of it, so nothing jumps where a clip is cut.
   */
  path: CameraPathIdSchema,
});
export type Stabilise = z.infer<typeof StabiliseSchema>;

const numbers = z.array(z.number().min(-1e7).max(1e7)).min(2).max(MOST_CAMERA_STEPS);
/** What release candidates of 0.4.0 wrote into every clip. */
export const OldStabiliseSchema = z
  .strictObject({
    ...settings,
    from: CameraPathSchema.shape.from,
    step: CameraPathSchema.shape.step,
    x: numbers,
    y: numbers,
    angle: numbers,
    scale: numbers,
  })
  .refine((s) => LISTS.every((k) => s[k].length === s.x.length));
