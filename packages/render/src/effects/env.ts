import type { Vec2 } from "@rune/document";
import type { FrameEffect, Rgba } from "@rune/motion";
import { COLOR } from "../gpu/glsl.ts";
import type { Gpu, Target, TargetKind, Uniforms } from "../gpu/gpu.ts";
import type { Lut } from "../look/cube.ts";

export interface EffectEnv {
  gpu: Gpu;
  /** Buffer pixels per composition pixel. */
  scale: number;
  /** Where the composition's top left corner lies in the buffer. */
  origin: readonly [number, number];
  /** Composition size. */
  width: number;
  height: number;
  time: number;
  fps: number;
  /** Where the layer itself lies in the buffer: x, y, width, height. */
  box: readonly [number, number, number, number];
  /** A new buffer, to be released, with what lies under this one. */
  backdrop?: () => Target;
  /** A loaded colour look. */
  look?: (assetId: string) => { key: string; lut: Lut } | null;
}

/** Takes over `input`: releases it and returns the result, which may be the same buffer. */
export type EffectPass = (env: EffectEnv, input: Target, params: FrameEffect["params"]) => Target;

export const num = (p: FrameEffect["params"], key: string) => p[key] as number;
export const color = (p: FrameEffect["params"], key: string) => [...(p[key] as Rgba)];
export const point = (p: FrameEffect["params"], key: string) => p[key] as Vec2;

/** Position of a fraction-of-the-composition point, in buffer pixels. */
export const place = (env: EffectEnv, [x, y]: Vec2) => [
  env.origin[0] + x * env.width * env.scale,
  env.origin[1] + y * env.height * env.scale,
];

/**
 * A full pass from `input` into a new buffer. The shader body gets `uTex`, `uSize`, the colour
 * functions, `p` (pixel centre in the buffer) and `at(q)` (bilinear read at a pixel position).
 */
export const shader = (body: string, head = "") => `
uniform sampler2D uTex;
uniform vec2 uSize;
out vec4 o;
${COLOR}
vec4 at(vec2 q) { return texture(uTex, q / uSize); }
${head}
void main() {
  vec2 p = gl_FragCoord.xy;
  ${body}
}`;

export function apply(
  env: EffectEnv,
  input: Target,
  fragment: string,
  uniforms: Uniforms = {},
  kind: TargetKind = "color",
): Target {
  const out = env.gpu.acquire(input.width, input.height, kind);
  env.gpu.pass(fragment, { ...uniforms, uTex: input.texture }, out);
  env.gpu.release(input);
  return out;
}
