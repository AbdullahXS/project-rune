/** Lift, gamma, gain and keying out a coloured screen. */
import { apply, color, type EffectPass, num, shader } from "./env.ts";
import { gaussian } from "./gaussian.ts";

const WHEELS = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  if (src.a <= 0.0) { o = src; return; }
  vec3 c = clamp(straight(src), 0.0, 1.0);
  c = c + uLift * (1.0 - c);
  c *= uGain;
  c = pow(max(c, 0.0), uGamma);
  o = vec4(clamp(c, 0.0, 1.0) * src.a, src.a);`,
  "uniform vec3 uLift, uGain, uGamma;",
);

export const colorWheels: EffectPass = (env, input, p) => {
  // Mid grey is neutral: a wheel pushes by how far its colour is from it.
  const push = (name: string) => {
    const amount = num(p, `${name}Amount`);
    return color(p, name)
      .slice(0, 3)
      .map((v) => (v - 128 / 255) * 2 * amount);
  };
  return apply(env, input, WHEELS, {
    uLift: push("lift").map((v) => v * 0.25),
    uGain: push("gain").map((v) => 1 + v * 0.5),
    uGamma: push("gamma").map((v) => Math.exp(-v * 0.7)),
  });
};

const CHROMA = `
vec2 chroma(vec3 c) {
  float y = dot(c, vec3(0.299, 0.587, 0.114));
  return vec2((c.b - y) * 0.564, (c.r - y) * 0.713);
}`;

const KEY = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  if (src.a <= 0.0) { o = src; return; }
  vec3 c = straight(src);
  vec2 key = chroma(uKey.rgb);
  float reach = max(length(key), 0.05);
  vec2 uv = chroma(c);
  float matte = smoothstep(uTolerance, uTolerance + uSoftness * 0.8 + 0.02,
    distance(uv, key) / reach);
  // Spill: take away what leans towards the screen's colour and keep the brightness.
  vec2 dir = key / reach;
  vec2 cut = dir * max(dot(uv, dir), 0.0) * uSpill;
  float y = dot(c, vec3(0.299, 0.587, 0.114));
  vec2 left = uv - cut;
  float r = y + left.y / 0.713;
  float b = y + left.x / 0.564;
  vec3 clean = vec3(r, (y - 0.299 * r - 0.114 * b) / 0.587, b);
  float a = src.a * matte;
  o = vec4(clamp(clean, 0.0, 1.0) * a, a);`,
  `uniform vec4 uKey; uniform float uTolerance, uSoftness, uSpill;${CHROMA}`,
);

/** Draws the edge in by blurring the cut: nothing outside the matte comes back. */
const CHOKE = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  float soft = smoothstep(0.25, 0.9, texture(uSoft, p / uSize).a);
  o = src * (src.a > 1e-5 ? min(soft / src.a, 1.0) : 0.0);`,
  "uniform sampler2D uSoft;",
);

export const chromaKey: EffectPass = (env, input, p) => {
  let out = apply(env, input, KEY, {
    uKey: color(p, "key"),
    uTolerance: num(p, "tolerance"),
    uSoftness: num(p, "softness"),
    uSpill: num(p, "spill"),
  });
  const edge = num(p, "edge") * env.scale;
  if (edge > 0.05) {
    const soft = gaussian(env.gpu, out, edge);
    out = apply(env, out, CHOKE, { uSoft: soft.texture });
    env.gpu.release(soft);
  }
  return out;
};
