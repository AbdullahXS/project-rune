import { type FrameMask, type Matrix, maxScale } from "@rune/motion";
import { gaussian } from "./effects/gaussian.ts";
import { pathSubpath } from "./geometry.ts";
import type { Gpu, Target } from "./gpu/gpu.ts";
import { COMBINE, COVER } from "./gpu/passes.ts";
import { drawPart } from "./sources/draw.ts";
import type { Sources } from "./sources/sources.ts";

const MODES = { add: 0, subtract: 1, intersect: 2 };

/**
 * The coverage of a layer's masks, in the red channel. `matrix` takes layer pixels to buffer
 * pixels. As in After Effects, a stack that starts by subtracting starts from everything.
 */
export function maskCoverage(
  gpu: Gpu,
  sources: Sources,
  masks: FrameMask[],
  matrix: Matrix,
  width: number,
  height: number,
): Target {
  let cover = gpu.acquire(width, height);
  const start = masks[0]?.mode === "add" ? 0 : 1;
  gpu.clear(cover, [start, start, start, start]);
  for (const mask of masks) {
    let one = gpu.acquire(width, height);
    gpu.clear(one);
    const path = pathSubpath(mask.path);
    const parts = sources.outline(JSON.stringify(mask.path), [path], mask.expansion, {
      matrix,
      width,
      height,
    });
    for (const part of parts) drawPart(gpu, one, part, matrix, 1);
    const sigma = (mask.feather * maxScale(matrix)) / 2.5;
    if (sigma > 0.25) {
      const soft = gaussian(gpu, one, sigma);
      gpu.release(one);
      one = soft;
    }
    const next = gpu.acquire(width, height);
    gpu.pass(
      COMBINE,
      {
        uTex: cover.texture,
        uNext: one.texture,
        uMode: MODES[mask.mode],
        uInverted: mask.inverted ? 1 : 0,
        uOpacity: mask.opacity,
      },
      next,
    );
    gpu.release(one);
    gpu.release(cover);
    cover = next;
  }
  return cover;
}

/** Cuts a layer buffer to its masks. Takes over `input`. */
export function applyMasks(
  gpu: Gpu,
  sources: Sources,
  input: Target,
  masks: FrameMask[],
  matrix: Matrix,
): Target {
  if (masks.length === 0) return input;
  const cover = maskCoverage(gpu, sources, masks, matrix, input.width, input.height);
  const out = gpu.acquire(input.width, input.height);
  gpu.pass(COVER, { uTex: input.texture, uCover: cover.texture }, out);
  gpu.release(cover);
  gpu.release(input);
  return out;
}
