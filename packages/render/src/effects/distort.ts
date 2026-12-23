import { NOISE } from "../gpu/glsl.ts";
import { apply, type EffectPass, num, place, point, shader } from "./env.ts";

const TURBULENCE = shader(
  `vec2 q = (p - uOrigin) / uScale / uCell;
  vec3 z = vec3(0.0, 0.0, uEvolution + uSeed * 19.19);
  vec2 d = vec2(fbm(vec3(q, 0.0) + z, uDetail), fbm(vec3(q + vec2(31.7, 11.3), 4.4) + z, uDetail));
  o = at(p + d * uAmount * uScale * 1.4);`,
  `uniform float uScale, uCell, uEvolution, uSeed, uDetail, uAmount;
uniform vec2 uOrigin;
${NOISE}`,
);

export const turbulence: EffectPass = (env, input, p) =>
  apply(env, input, TURBULENCE, {
    uOrigin: [...env.origin],
    uScale: env.scale,
    uCell: num(p, "size"),
    uEvolution: num(p, "evolution"),
    uSeed: num(p, "seed"),
    uDetail: num(p, "detail"),
    uAmount: num(p, "amount"),
  });

const RIPPLE = shader(
  `vec2 v = p - uCenter;
  float r = length(v);
  float wave = sin(6.2831853 * r / uLength - uPhase) * uAmplitude * smoothstep(0.0, uLength * 0.25, r);
  o = at(p - v / max(r, 1e-4) * wave);`,
  "uniform vec2 uCenter; uniform float uLength, uPhase, uAmplitude;",
);

export const ripple: EffectPass = (env, input, p) =>
  apply(env, input, RIPPLE, {
    uCenter: place(env, point(p, "center")),
    uLength: num(p, "wavelength") * env.scale,
    uPhase: (num(p, "phase") * Math.PI) / 180,
    uAmplitude: num(p, "amplitude") * env.scale,
  });

const ABERRATION = shader(
  `vec2 shift = uRadial == 1 ? (p - uCenter) / uHalf * uAmount : uDir * uAmount;
  vec4 r = at(p - shift);
  vec4 g = texelFetch(uTex, ivec2(p), 0);
  vec4 b = at(p + shift);
  o = vec4(r.r, g.g, b.b, max(g.a, max(r.a, b.a)));`,
  "uniform int uRadial; uniform vec2 uCenter, uDir; uniform float uHalf, uAmount;",
);

export const chromaticAberration: EffectPass = (env, input, p) => {
  const angle = (num(p, "angle") * Math.PI) / 180;
  if (num(p, "amount") <= 0) return input;
  return apply(env, input, ABERRATION, {
    uRadial: p.mode === "linear" ? 0 : 1,
    uCenter: place(env, [0.5, 0.5]),
    uHalf: (Math.hypot(env.width, env.height) * env.scale) / 2,
    uDir: [Math.cos(angle), Math.sin(angle)],
    uAmount: num(p, "amount") * env.scale,
  });
};

const GLITCH = shader(
  `vec2 q = (p - uOrigin) / uFrame;
  int slice = int(floor(q.y * uSlices));
  vec3 h = hash3(ivec3(slice, uStep, uSeed));
  // Neighbouring slices sometimes move together, which looks like torn blocks.
  vec3 block = hash3(ivec3(int(floor(q.y * uSlices / 4.0)), uStep + 977, uSeed));
  float shift = 0.0;
  if (h.x > 0.62) shift += (h.y * 2.0 - 1.0) * uAmount;
  if (block.x > 0.82) shift += (block.y * 2.0 - 1.0) * uAmount * 1.5;
  float split = uSplit * (block.z > 0.5 ? 1.0 : 0.35) * (h.z * 1.2 + 0.4);
  vec2 s = p - vec2(shift, 0.0);
  vec4 r = at(s - vec2(split, 0.0));
  vec4 g = at(s);
  vec4 b = at(s + vec2(split, 0.0));
  o = vec4(r.r, g.g, b.b, max(g.a, max(r.a, b.a)));`,
  `uniform float uAmount, uSlices, uSplit; uniform int uStep, uSeed; uniform vec2 uFrame, uOrigin;
${NOISE}`,
);

export const glitch: EffectPass = (env, input, p) =>
  apply(env, input, GLITCH, {
    uOrigin: [...env.origin],
    uFrame: [env.width * env.scale, env.height * env.scale],
    uAmount: num(p, "amount") * env.scale,
    uSlices: num(p, "slices"),
    uSplit: num(p, "split") * env.scale,
    // A new pattern twelve times a second, and whenever evolution passes a whole number.
    uStep: Math.floor(env.time * 12 + 1e-6) + Math.floor(num(p, "evolution")) * 131,
    uSeed: Math.round(num(p, "seed")),
  });
