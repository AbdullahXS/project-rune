import { COLOR, NOISE } from "../gpu/glsl.ts";
import type { Target } from "../gpu/gpu.ts";
import { apply, color, type EffectPass, num, shader } from "./env.ts";

/** What is bright enough to glow, as light, at half size. */
const EXTRACT = `
uniform sampler2D uTex;
uniform vec2 uSource;
uniform float uThreshold;
out vec4 o;
${COLOR}
vec3 bright(vec2 q) {
  vec3 c = texture(uTex, q / uSource).rgb;
  float level = max(c.r, max(c.g, c.b));
  float knee = 0.12;
  float k = smoothstep(uThreshold - knee, uThreshold + knee * 0.5, level);
  return toLinear(c) * k * step(1e-4, level);
}
void main() {
  vec2 c = gl_FragCoord.xy * 2.0;
  o = vec4(0.25 * (bright(c + vec2(-0.5, -0.5)) + bright(c + vec2(0.5, -0.5))
                 + bright(c + vec2(-0.5, 0.5)) + bright(c + vec2(0.5, 0.5))), 1.0);
}`;

/** The 13-tap filter of physically based bloom: no shimmer on small bright things. */
const DOWN = `
uniform sampler2D uTex;
uniform vec2 uSource;
out vec4 o;
vec3 s(float x, float y) { return texture(uTex, (gl_FragCoord.xy * 2.0 + vec2(x, y)) / uSource).rgb; }
void main() {
  vec3 c = s(0.0, 0.0) * 0.125;
  c += (s(-1.0, -1.0) + s(1.0, -1.0) + s(-1.0, 1.0) + s(1.0, 1.0)) * 0.125;
  c += (s(-2.0, -2.0) + s(2.0, -2.0) + s(-2.0, 2.0) + s(2.0, 2.0)) * 0.03125;
  c += (s(0.0, -2.0) + s(-2.0, 0.0) + s(2.0, 0.0) + s(0.0, 2.0)) * 0.0625;
  o = vec4(c, 1.0);
}`;

/** This level's light plus the wider levels below, through a 3x3 tent. */
const UP = `
uniform sampler2D uTex;
uniform sampler2D uBelow;
uniform vec2 uSource;
uniform float uWeight;
out vec4 o;
void main() {
  vec3 sum = vec3(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      float w = float((2 - abs(x)) * (2 - abs(y))) / 16.0;
      sum += w * texture(uBelow, (gl_FragCoord.xy * 0.5 + vec2(x, y)) / uSource).rgb;
    }
  }
  o = vec4(texelFetch(uTex, ivec2(gl_FragCoord.xy), 0).rgb * uWeight + sum, 1.0);
}`;

const ADD = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  vec3 light = texture(uGlow, p / uSize).rgb * uGain * toLinear(uTint.rgb) * uTint.a;
  // Added to what is seen over black, so the picture is unchanged where there is no glow.
  vec3 sum = toDisplay(toLinear(src.rgb) + light);
  vec3 alone = min(toDisplay(light), 1.0);
  float a = src.a + (1.0 - src.a) * max(alone.r, max(alone.g, alone.b));
  o = vec4(sum, min(1.0, max(a, min(1.0, max(sum.r, max(sum.g, sum.b)) * step(src.a, 0.999)))));`,
  "uniform sampler2D uGlow; uniform float uGain; uniform vec4 uTint;",
);

/** A wide bloom: light spread over many sizes at once, which gives a bright core and long tail. */
export const glow: EffectPass = (env, input, p) => {
  const intensity = num(p, "intensity");
  if (intensity <= 0) return input;
  const { gpu } = env;
  // Level k is 2^k buffer pixels wide, which is 2^k / scale in the composition.
  const finer = Math.log2(env.scale);
  const depth = Math.max(1, Math.min(10, Math.log2(Math.max(2, num(p, "radius"))) + finer));
  const count = Math.ceil(depth);
  const levels: Target[] = [];
  let from = input;
  for (let i = 0; i < count; i++) {
    const to = gpu.acquire(Math.ceil(from.width / 2), Math.ceil(from.height / 2));
    const source = [from.width, from.height];
    if (i === 0) {
      gpu.pass(
        EXTRACT,
        { uTex: from.texture, uSource: source, uThreshold: num(p, "threshold") },
        to,
      );
    } else gpu.pass(DOWN, { uTex: from.texture, uSource: source }, to);
    levels.push(to);
    from = to;
  }
  // The widest level fades in, so an animated radius has no steps. Widths are counted in
  // composition pixels, so a smaller preview gives its finest level the share it cannot resolve.
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const weights = levels.map((_, i) => clamp(i + 1 - finer) * clamp(depth - i));
  weights[0] = (weights[0] as number) + Math.max(0, -finer);
  let below = gpu.acquire(from.width, from.height);
  gpu.clear(below);
  let size = from;
  let total = 0;
  for (let i = count - 1; i >= 0; i--) {
    const level = levels[i] as Target;
    const out = gpu.acquire(level.width, level.height);
    gpu.pass(
      UP,
      {
        uTex: level.texture,
        uBelow: below.texture,
        uSource: [size.width, size.height],
        uWeight: weights[i] as number,
      },
      out,
    );
    total += weights[i] as number;
    gpu.release(below);
    below = out;
    size = level;
  }
  const out = apply(env, input, ADD, {
    uGlow: below.texture,
    uGain: (intensity * 2) / Math.max(2, total),
    uTint: color(p, "tint"),
  });
  gpu.release(below);
  for (const level of levels) gpu.release(level);
  return out;
};

const SWEEP = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  vec2 dir = vec2(cos(uAngle), sin(uAngle));
  vec2 half_ = uFrame * 0.5;
  float span = abs(dir.x) * half_.x + abs(dir.y) * half_.y;
  float d = dot(p - uOrigin - half_, dir) - (uPosition * 2.0 - 1.0) * span;
  float w = max(uWidth * 0.5, 0.5);
  float x = abs(d) / w;
  // Softness shapes the profile from a flat bar to a bell, with a brighter core like a reflection.
  float hard = 1.0 - uSoftness;
  float band = exp(-1.4 * pow(x, 2.0 + 24.0 * hard * hard))
             + 0.6 * exp(-40.0 * x * x) * uSoftness;
  vec3 light = toLinear(uColor.rgb) * uColor.a * band * uIntensity * 0.3 * src.a;
  vec3 base = toLinear(src.rgb);
  // Screened in linear light, so it rolls off instead of clipping to flat white.
  vec3 lit = base + light * max(1.0 - base, 0.0);
  o = vec4(toDisplay(lit), src.a);`,
  `uniform float uAngle, uPosition, uWidth, uSoftness, uIntensity;
uniform vec2 uOrigin;
uniform vec2 uFrame; uniform vec4 uColor;`,
);

export const lightSweep: EffectPass = (env, input, p) =>
  apply(env, input, SWEEP, {
    uAngle: (num(p, "angle") * Math.PI) / 180,
    uPosition: num(p, "position"),
    uWidth: num(p, "width") * env.scale,
    uSoftness: num(p, "softness"),
    uIntensity: num(p, "intensity"),
    uColor: color(p, "color"),
    uOrigin: [...env.origin],
    uFrame: [env.width * env.scale, env.height * env.scale],
  });

const LEAK = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  vec2 q = (p - uOrigin) / uFrame;
  vec2 n = vec2(q.x * uAspect, q.y) * 1.4 / uScale;
  vec3 drift = vec3(uEvolution * 0.13, -uEvolution * 0.07, uEvolution * 0.21 + uSeed * 7.31);
  vec2 warp = vec2(noise(vec3(n * 1.3, 3.1) + drift), noise(vec3(n * 1.3, 9.7) + drift));
  float a = noise(vec3(n + warp * 0.6, 0.0) + drift) * 0.5 + 0.5;
  float b = noise(vec3(n * 0.8 - warp * 0.5, 5.0) + drift.yxz) * 0.5 + 0.5;
  // Leaks come in from the edges.
  float edge = smoothstep(0.15, 0.75, length((q - 0.5) * vec2(1.15, 1.0)));
  float warm = pow(smoothstep(0.42, 0.88, a), 1.6) * (0.35 + 0.65 * edge);
  float cool = pow(smoothstep(0.46, 0.92, b), 1.8) * (0.2 + 0.8 * edge);
  vec3 light = toLinear(uWarm.rgb) * uWarm.a * warm * 1.3 + toLinear(uCool.rgb) * uCool.a * cool;
  light = (light + pow(warm, 3.0) * 0.6) * uAmount * src.a;
  vec3 base = toLinear(src.rgb);
  // Screen in linear light: bright areas roll off instead of clipping flat.
  vec3 lit = 1.0 - (1.0 - min(base, 1.0)) * exp(-light);
  o = vec4(toDisplay(max(lit, base)), src.a);`,
  `uniform float uScale, uEvolution, uSeed, uAmount, uAspect;
uniform vec2 uOrigin;
uniform vec2 uFrame; uniform vec4 uWarm, uCool;
${NOISE}`,
);

export const lightLeak: EffectPass = (env, input, p) =>
  apply(env, input, LEAK, {
    uAmount: num(p, "amount"),
    uScale: num(p, "scale"),
    uEvolution: num(p, "evolution"),
    uSeed: num(p, "seed"),
    uWarm: color(p, "warm"),
    uCool: color(p, "cool"),
    uOrigin: [...env.origin],
    uAspect: env.width / env.height,
    uFrame: [env.width * env.scale, env.height * env.scale],
  });
