import type { EffectType } from "@rune/document";
import type { FrameEffect } from "@rune/motion";
import { blur, directionalBlur, zoomBlur } from "./blur.ts";
import { adjust, curves, gradientMap, levels } from "./colour.ts";
import { chromaticAberration, glitch, ripple, turbulence } from "./distort.ts";
import { type EffectPass, num } from "./env.ts";
import { grain, vignette } from "./finish.ts";
import { colorField, godRays, lensFlare } from "./generate.ts";
import { glass } from "./glass.ts";
import { chromaKey, colorWheels } from "./grade.ts";
import { glow, lightLeak, lightSweep } from "./light.ts";
import { look } from "./look.ts";
import { bevel, dropShadow, outline } from "./style.ts";
import { innerGlow, innerShadow, longShadow } from "./style-inner.ts";
import { halftone, posterize, scanlines, sharpen } from "./stylise.ts";
import { dissolve, linearWipe, radialWipe } from "./transition.ts";
import { bulge, mirror, pixelate, twirl, waveWarp } from "./warp.ts";

/** One pass per entry of the document's effect table; the type makes a missing one an error. */
export const EFFECT_PASSES: Record<EffectType, EffectPass> = {
  blur,
  directionalBlur,
  zoomBlur,
  glow,
  lightSweep,
  lightLeak,
  dropShadow,
  outline,
  bevel,
  adjust,
  levels,
  curves,
  look,
  gradientMap,
  turbulence,
  ripple,
  chromaticAberration,
  glitch,
  grain,
  vignette,
  innerShadow,
  innerGlow,
  longShadow,
  glass,
  godRays,
  lensFlare,
  colorField,
  bulge,
  twirl,
  waveWarp,
  mirror,
  pixelate,
  posterize,
  halftone,
  scanlines,
  sharpen,
  colorWheels,
  chromaKey,
  linearWipe,
  radialWipe,
  dissolve,
};

/** Effects that paint or gather beyond the layer, anywhere in the frame. */
export const fillsFrame = (effects: FrameEffect[]) =>
  effects.some((e) => e.type === "lensFlare" || e.type === "godRays" || e.type === "mirror");

/** How far, in composition pixels, the effects can carry or gather content beyond its place. */
export function effectReach(effects: FrameEffect[], width: number, height: number): number {
  let reach = 0;
  for (const { type, params: p } of effects) {
    if (type === "blur") reach += num(p, "radius") * 1.5;
    else if (type === "directionalBlur") reach += num(p, "length") / 2;
    else if (type === "zoomBlur") reach += (num(p, "amount") * Math.max(width, height)) / 2;
    else if (type === "glow") reach += num(p, "radius") * 3;
    else if (type === "dropShadow") reach += num(p, "distance") + num(p, "radius") * 1.5;
    else if (type === "outline") reach += num(p, "width") + 2;
    else if (type === "bevel") reach += num(p, "size");
    else if (type === "turbulence") reach += num(p, "amount");
    else if (type === "ripple") reach += num(p, "amplitude");
    else if (type === "chromaticAberration") reach += num(p, "amount") * 1.5;
    else if (type === "glitch") reach += num(p, "amount") * 2.5 + num(p, "split") * 2;
    else if (type === "innerShadow") reach += num(p, "distance") + num(p, "radius") * 1.5;
    else if (type === "innerGlow") reach += num(p, "radius") * 1.5;
    else if (type === "longShadow") reach += num(p, "length");
    else if (type === "glass") reach += num(p, "blur") * 1.5 + num(p, "refraction");
    else if (type === "bulge") reach += Math.abs(num(p, "amount")) * num(p, "radius") * 0.3;
    else if (type === "twirl") reach += num(p, "radius") * 0.25;
    else if (type === "waveWarp") reach += num(p, "amplitude");
    else if (type === "pixelate") reach += num(p, "size");
  }
  return reach;
}
