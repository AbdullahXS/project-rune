/** Ways to leave: at progress 0 the whole layer shows, at 1 nothing of it. */
import { NOISE } from "../gpu/glsl.ts";
import { apply, color, type EffectPass, num, place, point, shader } from "./env.ts";

const LINEAR = shader(
  `float span = abs(uDir.x) * uBox.z + abs(uDir.y) * uBox.w;
  float t = dot(p - uBox.xy - uBox.zw * 0.5, uDir) / max(span, 1.0) + 0.5;
  float soft = max(uSoftness, 1.0) / max(span, 1.0);
  float edge = uProgress * (1.0 + soft) - soft;
  o = texelFetch(uTex, ivec2(p), 0) * smoothstep(edge, edge + soft, t);`,
  "uniform vec4 uBox; uniform vec2 uDir; uniform float uSoftness, uProgress;",
);

export const linearWipe: EffectPass = (env, input, p) => {
  if (num(p, "progress") <= 0) return input;
  const angle = (num(p, "angle") * Math.PI) / 180;
  return apply(env, input, LINEAR, {
    uBox: [...env.box],
    uDir: [Math.cos(angle), Math.sin(angle)],
    uSoftness: num(p, "softness") * env.scale,
    uProgress: num(p, "progress"),
  });
};

const RADIAL = shader(
  `vec2 v = p - uCenter;
  float turn = fract((atan(v.y, v.x) - uStart) / 6.2831853);
  // At least a pixel wide at every distance from the centre.
  float soft = max(uSoftness, 1.0 / (6.2831853 * max(length(v), 1.0)));
  float edge = uProgress * (1.0 + soft) - soft;
  float shown = smoothstep(edge, edge + soft, turn);
  // The other side of the hand, where the circle closes.
  shown = max(shown, 0.0) * mix(1.0, smoothstep(0.0, soft, 1.0 - turn),
    clamp(uProgress / soft, 0.0, 1.0));
  o = texelFetch(uTex, ivec2(p), 0) * shown;`,
  "uniform vec2 uCenter; uniform float uStart, uSoftness, uProgress;",
);

export const radialWipe: EffectPass = (env, input, p) => {
  if (num(p, "progress") <= 0) return input;
  return apply(env, input, RADIAL, {
    uCenter: place(env, point(p, "center")),
    uStart: (num(p, "angle") * Math.PI) / 180,
    uSoftness: num(p, "softness") / 360,
    uProgress: num(p, "progress"),
  });
};

const DISSOLVE = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  if (src.a <= 0.0) { o = src; return; }
  vec2 q = (p - uOrigin) / uScale / uCell;
  float z = uSeed * 13.7;
  vec2 warp = vec2(noise(vec3(q * 1.7, z + 5.0)), noise(vec3(q * 1.7, z + 9.0)));
  float n = clamp(fbm(vec3(q + warp * 0.35, z), 4.0) * 1.3 + 0.5, 0.0, 1.0);
  float soft = max(uSoftness * 0.5, 0.008);
  float band = 0.09 * min(uEdge, 1.0);
  float cut = mix(-soft - band, 1.0 + soft, uProgress);
  float shown = smoothstep(cut - soft, cut + soft, n);
  // Embers: hot at the torn edge, the colour a little further in.
  float near = 1.0 - smoothstep(0.0, band + 1e-4, n - cut - soft);
  float hot = near * near * min(uEdge, 1.0);
  vec3 c = toLinear(straight(src));
  vec3 ember = toLinear(uColor.rgb) * uColor.a;
  c = mix(c, ember * (0.8 + uEdge * 0.25) + pow(hot, 4.0) * uEdge * 0.2, hot);
  float a = src.a * shown;
  o = vec4(toDisplay(min(c, 1.0)) * a, a);`,
  `uniform vec2 uOrigin; uniform float uScale, uCell, uSeed, uSoftness, uProgress, uEdge;
uniform vec4 uColor;
${NOISE}`,
);

export const dissolve: EffectPass = (env, input, p) => {
  if (num(p, "progress") <= 0) return input;
  return apply(env, input, DISSOLVE, {
    uOrigin: [...env.origin],
    uScale: env.scale,
    uCell: num(p, "size"),
    uSeed: num(p, "seed"),
    uSoftness: num(p, "softness"),
    uProgress: num(p, "progress"),
    uEdge: num(p, "edge"),
    uColor: color(p, "color"),
  });
};
