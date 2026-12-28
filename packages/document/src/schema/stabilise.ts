import { z } from "zod";

/**
 * How the camera of a piece of footage moved, and how much of that is taken back. Times are seconds
 * inside the file, so trimming, cutting and speed leave it right.
 */
/** What each setting may be. */
export const STABILISE_LIMITS = {
  strength: [0, 1],
  smoothness: [0.1, 10],
  zoom: [1, 2],
} as const;

const path = z.array(z.number().min(-1e7).max(1e7)).min(2).max(40000);

export const StabiliseSchema = z
  .strictObject({
    /** 0 leaves the picture as filmed, 1 moves it along the smooth path only. */
    strength: z.number().min(STABILISE_LIMITS.strength[0]).max(STABILISE_LIMITS.strength[1]),
    /** Seconds of camera movement that are evened out. */
    smoothness: z.number().min(STABILISE_LIMITS.smoothness[0]).max(STABILISE_LIMITS.smoothness[1]),
    /** The most the picture may be enlarged to hide its edges. */
    zoom: z.number().min(STABILISE_LIMITS.zoom[0]).max(STABILISE_LIMITS.zoom[1]),
    /** Second of the file of the first entry, and seconds between entries. */
    from: z.number().min(0).max(360000),
    step: z.number().min(0.001).max(2),
    /** Movement added up since the first entry: pixels, radians, natural logarithm of size. */
    x: path,
    y: path,
    angle: path,
    scale: path,
  })
  .refine((s) => [s.y, s.angle, s.scale].every((p) => p.length === s.x.length), {
    message: "The camera path has lists of different lengths",
  });
export type Stabilise = z.infer<typeof StabiliseSchema>;
