import type { Target } from "../gpu/gpu.ts";
import { apply, color, type EffectPass, num, shader } from "./env.ts";
import { gaussian } from "./gaussian.ts";

const SHADOW = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  float a = texture(uShadow, (p - uOffset) / uSize).a * uColor.a * uOpacity;
  o = src + vec4(uColor.rgb * a, a) * (1.0 - src.a);`,
  "uniform sampler2D uShadow; uniform vec2 uOffset; uniform vec4 uColor; uniform float uOpacity;",
);

export const dropShadow: EffectPass = (env, input, p) => {
  const angle = (num(p, "angle") * Math.PI) / 180;
  const distance = num(p, "distance") * env.scale;
  const soft = gaussian(env.gpu, input, Math.max(0.01, (num(p, "radius") * env.scale) / 2));
  const out = apply(env, input, SHADOW, {
    uShadow: soft.texture,
    uOffset: [Math.cos(angle) * distance, Math.sin(angle) * distance],
    uColor: color(p, "color"),
    uOpacity: num(p, "opacity"),
  });
  env.gpu.release(soft);
  return out;
};

/** Each covered pixel starts as its own nearest seed: position and coverage. */
const SEED = shader(
  `float a = texelFetch(uTex, ivec2(p), 0).a;
  o = a >= 0.5 ? vec4(p, a, 1.0) : vec4(-1e5, -1e5, 0.0, 0.0);`,
);

/** Jump flooding: every pixel learns where the nearest covered one is. */
const FLOOD = shader(
  `vec4 best = texelFetch(uTex, ivec2(p), 0);
  float near = best.w > 0.0 ? distance(p, best.xy) - best.z : 1e9;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 q = ivec2(p) + ivec2(x, y) * uStep;
      if (any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, ivec2(uSize)))) continue;
      vec4 s = texelFetch(uTex, q, 0);
      if (s.w <= 0.0) continue;
      float d = distance(p, s.xy) - s.z;
      if (d < near) { near = d; best = s; }
    }
  }
  o = best;`,
  "uniform int uStep;",
);

const OUTLINE = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  vec4 s = texelFetch(uSeeds, ivec2(p), 0);
  // The edge of a pixel with coverage z lies z pixels past its near side.
  float d = s.w > 0.0 ? distance(p, s.xy) - (s.z - 0.5) : 1e9;
  float a = clamp(uWidth - d + 0.5, 0.0, 1.0) * uColor.a;
  o = src + vec4(uColor.rgb * a, a) * (1.0 - src.a);`,
  "uniform sampler2D uSeeds; uniform float uWidth; uniform vec4 uColor;",
);

export const outline: EffectPass = (env, input, p) => {
  const width = num(p, "width") * env.scale;
  if (width <= 0) return input;
  const { gpu } = env;
  let seeds = gpu.acquire(input.width, input.height, "nearest");
  gpu.pass(SEED, { uTex: input.texture }, seeds);
  const flood = (step: number) => {
    seeds = apply(env, seeds, FLOOD, { uStep: step }, "nearest");
  };
  for (let step = 2 ** Math.ceil(Math.log2(width + 1)); step >= 1; step /= 2) flood(step);
  flood(1);
  const out = apply(env, input, OUTLINE, {
    uSeeds: seeds.texture,
    uWidth: width,
    uColor: color(p, "color"),
  });
  gpu.release(seeds);
  return out;
};

/**
 * The height field is the softened coverage: it rises over `size` pixels inside the edge. Its slope
 * gives a normal, and the light on that normal brightens or darkens the flat picture.
 */
const BEVEL = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  if (src.a <= 0.0) { o = src; return; }
  float e = max(1.0, uSize_ * 0.08);
  vec2 slope = vec2(height(p + vec2(e, 0.0)) - height(p - vec2(e, 0.0)),
                    height(p + vec2(0.0, e)) - height(p - vec2(0.0, e))) / (2.0 * e);
  vec3 normal = normalize(vec3(-slope * uSize_ * uDepth * 0.7, 1.0));
  vec3 light = normalize(vec3(cos(uAngle), sin(uAngle), 0.9));
  float diffuse = dot(normal, light) - light.z;
  vec3 half_ = normalize(light + vec3(0.0, 0.0, 1.0));
  float flat_ = pow(half_.z, 40.0);
  float spec = max(pow(max(dot(normal, half_), 0.0), 40.0) - flat_, 0.0);
  vec3 c = toLinear(straight(src));
  float hi = clamp(max(diffuse, 0.0) * 1.3 + spec * 0.8, 0.0, 1.0) * uHighlight.a;
  // Capped, so the side facing away keeps some of its colour.
  float lo = clamp(-diffuse, 0.0, 1.0) * 0.75 * uShadow.a;
  c = mix(c, 1.0 - (1.0 - c) * (1.0 - toLinear(uHighlight.rgb)), hi);
  c = mix(c, c * toLinear(uShadow.rgb), lo);
  o = vec4(toDisplay(c) * src.a, src.a);`,
  `uniform sampler2D uHeight; uniform float uSize_, uDepth, uAngle; uniform vec4 uHighlight, uShadow;
float height(vec2 q) {
  // From well below one half, so sharp tips rise too.
  float h = clamp((texture(uHeight, q / uSize).a - 0.2) / 0.8, 0.0, 1.0);
  return h * h * (3.0 - 2.0 * h) * 0.5 + h * 0.5;
}`,
);

export const bevel: EffectPass = (env, input, p) => {
  const size = num(p, "size") * env.scale;
  if (size < 0.5 || num(p, "depth") <= 0) return input;
  const soft: Target = gaussian(env.gpu, input, size / 2.5, "float");
  const out = apply(env, input, BEVEL, {
    uHeight: soft.texture,
    uSize_: size,
    uDepth: num(p, "depth"),
    uAngle: (num(p, "angle") * Math.PI) / 180,
    uHighlight: color(p, "highlight"),
    uShadow: color(p, "shadow"),
  });
  env.gpu.release(soft);
  return out;
};
