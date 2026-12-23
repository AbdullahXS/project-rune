/** Posterise, halftone, scanlines and sharpening. */
import { apply, color, type EffectPass, num, shader } from "./env.ts";
import { gaussian } from "./gaussian.ts";

const POSTERIZE = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  if (src.a <= 0.0) { o = src; return; }
  vec3 x = clamp(straight(src), 0.0, 1.0) * uLevels;
  // A hair of softness, so the steps do not crawl.
  vec3 step_ = min(floor(x) + smoothstep(0.96, 1.0, fract(x)), uLevels - 1.0);
  o = vec4(step_ / (uLevels - 1.0) * src.a, src.a);`,
  "uniform float uLevels;",
);

export const posterize: EffectPass = (env, input, p) =>
  apply(env, input, POSTERIZE, { uLevels: Math.max(2, Math.round(num(p, "levels"))) });

const HALFTONE = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  if (src.a <= 0.0) { o = src; return; }
  vec3 result;
  if (uInk == 1) {
    float tone;
    vec4 c = dot_(0.0, tone);
    float cover = c.x;
    result = mix(uPaper.rgb, uInkColor.rgb, cover);
  } else {
    // The four printing screens at their classic angles.
    float k1, k2, k3, k4;
    vec4 c = dot_(-0.5236, k1), m = dot_(0.5236, k2), y = dot_(-0.7854, k3), k = dot_(0.0, k4);
    result = (1.0 - vec3(c.y, m.z, y.w)) * (1.0 - k.x);
  }
  // Screens finer than the preview can hold turn back into the picture.
  float fine = clamp((uCell - 1.5) / 1.5, 0.0, 1.0);
  o = vec4(mix(straight(src), result, fine) * src.a, src.a);`,
  `uniform float uCell, uAngle; uniform int uInk;
uniform vec2 uOrigin; uniform vec4 uInkColor, uPaper;
/** Coverage of the dot of one screen here: x for black, yzw for cyan, magenta, yellow. */
vec4 dot_(float turn, out float tone) {
  float a = uAngle + turn;
  mat2 r = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec2 g = transpose(r) * (gl_FragCoord.xy - uOrigin) / uCell;
  vec2 middle = floor(g) + 0.5;
  vec2 q = r * middle * uCell + uOrigin;
  vec2 quarter = r * vec2(uCell * 0.25);
  vec4 s = 0.25 * (texture(uTex, (q + quarter) / uSize) + texture(uTex, (q - quarter) / uSize)
    + texture(uTex, (q + vec2(-quarter.y, quarter.x)) / uSize)
    + texture(uTex, (q - vec2(-quarter.y, quarter.x)) / uSize));
  vec3 c = s.a > 1e-4 ? s.rgb / s.a : vec3(1.0);
  float black = uInk == 1 ? 1.0 - luma(c) : 1.0 - max(c.r, max(c.g, c.b));
  vec3 cmy = (1.0 - c - black) / max(1.0 - black, 1e-3);
  vec4 amount = vec4(black, cmy);
  tone = black;
  // The dot's area follows the tone; near full tone it grows on to close the gaps.
  vec4 full = clamp(amount, 0.0, 1.0);
  vec4 radius = sqrt(full) * uCell * (0.564 + 0.156 * full * full * full * full);
  float d = length(g - middle) * uCell;
  return clamp(radius - d + 0.5, 0.0, 1.0) * step(0.004, amount);
}`,
);

export const halftone: EffectPass = (env, input, p) =>
  apply(env, input, HALFTONE, {
    uCell: num(p, "size") * env.scale,
    uAngle: (num(p, "angle") * Math.PI) / 180,
    uInk: p.mode === "ink" ? 1 : 0,
    uOrigin: [...env.origin],
    uInkColor: color(p, "ink"),
    uPaper: color(p, "paper"),
  });

const SCANLINES = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  if (src.a <= 0.0) { o = src; return; }
  float y = ((p.y - uOrigin.y) / uScale - uShift) / uSpacing;
  // Lines finer than the preview's pixels become their average.
  float wave = cos(6.2831853 * y) * clamp(uSpacing * uScale - 1.5, 0.0, 1.0);
  float light = 1.0 - uStrength * (0.5 - 0.5 * wave);
  vec3 c = toLinear(straight(src)) * light * (1.0 + uStrength * 0.25);
  o = vec4(min(toDisplay(c), 1.0) * src.a, src.a);`,
  "uniform float uScale, uShift, uSpacing, uStrength; uniform vec2 uOrigin;",
);

export const scanlines: EffectPass = (env, input, p) => {
  if (num(p, "strength") <= 0) return input;
  return apply(env, input, SCANLINES, {
    uScale: env.scale,
    uShift: num(p, "speed") * env.time,
    uSpacing: num(p, "spacing"),
    uStrength: num(p, "strength"),
    uOrigin: [...env.origin],
  });
};

const SHARPEN = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  if (src.a <= 0.0) { o = src; return; }
  vec4 soft = texture(uSoft, p / uSize);
  vec3 c = straight(src);
  // Only brightness is sharpened, so edges do not gain coloured fringes.
  float detail = luma(c - straight(soft)) * uAmount;
  o = vec4(clamp(c + detail, 0.0, 1.0) * src.a, src.a);`,
  "uniform sampler2D uSoft; uniform float uAmount;",
);

export const sharpen: EffectPass = (env, input, p) => {
  if (num(p, "amount") <= 0) return input;
  const soft = gaussian(env.gpu, input, Math.max(0.3, (num(p, "radius") * env.scale) / 2));
  const out = apply(env, input, SHARPEN, { uSoft: soft.texture, uAmount: num(p, "amount") });
  env.gpu.release(soft);
  return out;
};
