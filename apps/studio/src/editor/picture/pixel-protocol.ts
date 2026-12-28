import type { PictureAdjust } from "@rune/document";

export interface ToPixels {
  id: number;
  /** Names the source, so that it is decoded once. */
  sha: string;
  file: Blob;
  /** What `adjust.mask` stands for. */
  mask?: { sha: string; file: Blob };
  adjust: PictureAdjust;
  /** Longest side of the result. */
  max: number;
  mime: "image/jpeg" | "image/webp" | "image/png";
  quality: number;
}
export type FromPixels =
  { id: number; blob: Blob; width: number; height: number } | { id: number; error: string };
