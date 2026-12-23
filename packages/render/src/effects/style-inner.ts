/** Shadows and glow that live inside a shape, and the long flat shadow. */
import { apply, color, type EffectPass, num, shader } from "./env.ts";
import { gaussian } from "./gaussian.ts";

const INNER_SHADOW = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  float outside = 1.0 - texture(uSoft, (p - uOffset) / uSize).a;
  float k = clamp(outside * uColor.a * uOpacity, 0.0, 1.0);
  o = vec4(mix(src.rgb, uColor.rgb * src.a, k), src.a);`,
  "uniform sampler2D uSoft; uniform vec2 uOffset; uniform vec4 uColor; uniform float uOpacity;",
);

export const innerShadow: EffectPass = (env, input, p) => {
  const angle = (num(p, "angle") * Math.PI) / 180;
  const distance = num(p, "distance") * env.scale;
  const soft = gaussian(env.gpu, input, Math.max(0.01, (num(p, "radius") * env.scale) / 2));
  const out = apply(env, input, INNER_SHADOW, {
    uSoft: soft.texture,
    uOffset: [Math.cos(angle) * distance, Math.sin(angle) * distance],
    uColor: color(p, "color"),
    uOpacity: num(p, "opacity"),
  });
  env.gpu.release(soft);
  return out;
};

const INNER_GLOW = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  if (src.a <= 0.0) { o = src; return; }
  // Half covered at a straight edge, so twice what is missing fills the edge itself.
  float near = clamp((1.0 - texture(uSoft, p / uSize).a / src.a) * 2.0, 0.0, 1.0);
  vec3 light = toLinear(uColor.rgb) * clamp(pow(near, 1.5) * uColor.a * uIntensity, 0.0, 1.0);
  vec3 base = toLinear(straight(src));
  o = vec4(min(toDisplay(base + light * max(1.0 - base * 0.6, 0.0)), 1.0) * src.a, src.a);`,
  "uniform sampler2D uSoft; uniform vec4 uColor; uniform float uIntensity;",
);

export const innerGlow: EffectPass = (env, input, p) => {
  const radius = num(p, "radius") * env.scale;
  if (radius < 0.5 || num(p, "intensity") <= 0) return input;
  const soft = gaussian(env.gpu, input, radius / 2);
  const out = apply(env, input, INNER_GLOW, {
    uSoft: soft.texture,
    uColor: color(p, "color"),
    uIntensity: num(p, "intensity"),
  });
  env.gpu.release(soft);
  return out;
};

/** Each pass looks three steps back, so the reach grows four times. */
const SWEEP = shader(
  `float best = texelFetch(uTex, ivec2(p), 0).a;
  for (int i = 1; i <= 3; i++) {
    vec2 q = p - uStep * float(i);
    if (any(lessThan(q, vec2(0.0))) || any(greaterThan(q, uSize))) break;
    best = max(best, texture(uTex, q / uSize).a - uFall * float(i));
  }
  o = vec4(best);`,
  "uniform vec2 uStep; uniform float uFall;",
);

const UNDER = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  float a = texelFetch(uShadow, ivec2(p), 0).a * uColor.a * uOpacity;
  o = src + vec4(uColor.rgb * a, a) * (1.0 - src.a);`,
  "uniform sampler2D uShadow; uniform vec4 uColor; uniform float uOpacity;",
);

export const longShadow: EffectPass = (env, input, p) => {
  const length = num(p, "length") * env.scale;
  if (length < 0.5 || num(p, "opacity") <= 0) return input;
  const { gpu } = env;
  const angle = (num(p, "angle") * Math.PI) / 180;
  const dir = [Math.cos(angle), Math.sin(angle)] as const;
  const fall = num(p, "fade") / length;
  let shadow = gpu.acquire(input.width, input.height);
  gpu.pass(SWEEP, { uTex: input.texture, uStep: [0, 0], uFall: 0 }, shadow);
  // Steps of 1, 4, 16 … pixels reach every whole distance; the last one covers what is left.
  for (let reached = 0, step = 1; reached < length - 1e-6; step *= 4) {
    const size = Math.min(step, (length - reached) / 3);
    shadow = apply(env, shadow, SWEEP, {
      uStep: [dir[0] * size, dir[1] * size],
      uFall: fall * size,
    });
    reached += size * 3;
    if (size < step) break;
  }
  const out = apply(env, input, UNDER, {
    uShadow: shadow.texture,
    uColor: color(p, "color"),
    uOpacity: num(p, "opacity"),
  });
  gpu.release(shadow);
  return out;
};
