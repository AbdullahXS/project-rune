import { NOISE } from "../gpu/glsl.ts";
import { apply, color, type EffectPass, num, shader } from "./env.ts";

const GRAIN = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  if (src.a <= 0.0) { o = src; return; }
  vec2 q = (p - uOrigin) / uScale / uGrain;
  // Each frame reads its own slice of noise, far from the last one.
  float z = float(uFrame) * 7.37 + 0.5;
  float n = noise(vec3(q, z)) * 0.72 + noise(vec3(q * 2.3 + 41.0, z + 3.0)) * 0.42;
  // When a preview pixel covers many grains, they average out, as in the full picture.
  n *= clamp(uGrain * uScale * 1.25, 0.0, 1.0);
  vec3 c = straight(src);
  // Film grain is strongest in the midtones.
  float weight = 0.35 + 2.6 * clamp(luma(c) * (1.0 - luma(c)), 0.0, 0.25);
  c = clamp(c + n * uAmount * 0.55 * weight, 0.0, 1.0);
  o = vec4(c * src.a, src.a);`,
  `uniform float uScale, uGrain, uAmount; uniform int uFrame;
uniform vec2 uOrigin;
${NOISE}`,
);

export const grain: EffectPass = (env, input, p) =>
  apply(env, input, GRAIN, {
    uOrigin: [...env.origin],
    uScale: env.scale,
    uGrain: num(p, "size"),
    uAmount: num(p, "amount"),
    uFrame: Math.floor(env.time * env.fps + 1e-4),
  });

const VIGNETTE = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  vec2 q = (p - uOrigin) / uFrame * 2.0 - 1.0;
  // 1 is the corner.
  float d = length(q) * 0.70710678;
  float soft = max(uSoftness * 0.6, 0.002);
  float k = smoothstep(uRadius - soft, uRadius + soft, d) * uAmount * uColor.a;
  o = vec4(mix(src.rgb, uColor.rgb * src.a, k), src.a);`,
  "uniform float uRadius, uSoftness, uAmount; uniform vec2 uFrame, uOrigin; uniform vec4 uColor;",
);

export const vignette: EffectPass = (env, input, p) =>
  apply(env, input, VIGNETTE, {
    uOrigin: [...env.origin],
    uFrame: [env.width * env.scale, env.height * env.scale],
    uRadius: num(p, "radius"),
    uSoftness: num(p, "softness"),
    uAmount: num(p, "amount"),
    uColor: color(p, "color"),
  });
