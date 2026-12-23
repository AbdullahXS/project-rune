/** Bulge, twirl, waves, kaleidoscope and pixel blocks. */
import { apply, type EffectEnv, type EffectPass, num, place, point, shader } from "./env.ts";

const around = (env: EffectEnv, center: [number, number], radius: number) => ({
  uCenter: place(env, center),
  uRadius: radius * env.scale,
});

const BULGE = shader(
  `vec2 v = p - uCenter;
  float x = length(v) / uRadius;
  float fall = max(1.0 - x * x, 0.0);
  o = at(uCenter + v * max(1.0 - uAmount * fall * fall, 0.04));`,
  "uniform vec2 uCenter; uniform float uRadius, uAmount;",
);

export const bulge: EffectPass = (env, input, p) =>
  apply(env, input, BULGE, {
    ...around(env, point(p, "center"), num(p, "radius")),
    uAmount: num(p, "amount"),
  });

const TWIRL = shader(
  `vec2 v = p - uCenter;
  float fall = max(1.0 - length(v) / uRadius, 0.0);
  float a = -uAngle * fall * fall;
  o = at(uCenter + mat2(cos(a), sin(a), -sin(a), cos(a)) * v);`,
  "uniform vec2 uCenter; uniform float uRadius, uAngle;",
);

export const twirl: EffectPass = (env, input, p) =>
  apply(env, input, TWIRL, {
    ...around(env, point(p, "center"), num(p, "radius")),
    uAngle: (num(p, "angle") * Math.PI) / 180,
  });

const WAVE = shader(
  `float along = dot(p - uOrigin, uDir);
  float wave = sin(6.2831853 * along / uLength - uPhase) * uAmplitude;
  o = at(p - vec2(-uDir.y, uDir.x) * wave);`,
  "uniform vec2 uOrigin, uDir; uniform float uLength, uPhase, uAmplitude;",
);

export const waveWarp: EffectPass = (env, input, p) => {
  if (num(p, "amplitude") <= 0) return input;
  const angle = (num(p, "angle") * Math.PI) / 180;
  return apply(env, input, WAVE, {
    uOrigin: [...env.origin],
    uDir: [Math.cos(angle), Math.sin(angle)],
    uLength: num(p, "wavelength") * env.scale,
    uPhase: (num(p, "phase") * Math.PI) / 180 + num(p, "speed") * env.time * Math.PI * 2,
    uAmplitude: num(p, "amplitude") * env.scale,
  });
};

const MIRROR = shader(
  `vec2 v = p - uCenter;
  float sector = 6.2831853 / uSegments;
  float a = mod(atan(v.y, v.x) - uAngle, sector);
  a = min(a, sector - a) + uAngle;
  vec2 q = uCenter + vec2(cos(a), sin(a)) * length(v) - uOrigin;
  // Past the edge of the composition the picture folds back.
  q = uFrame - abs(uFrame - mod(q, uFrame * 2.0));
  o = at(q + uOrigin);`,
  "uniform vec2 uCenter, uOrigin, uFrame; uniform float uSegments, uAngle;",
);

export const mirror: EffectPass = (env, input, p) =>
  apply(env, input, MIRROR, {
    uCenter: place(env, point(p, "center")),
    uOrigin: [...env.origin],
    uFrame: [env.width * env.scale, env.height * env.scale],
    uSegments: Math.max(1, Math.round(num(p, "segments"))),
    uAngle: (num(p, "angle") * Math.PI) / 180,
  });

const PIXELATE = shader(
  `// Blocks are counted from the middle of the composition, so it stays symmetrical.
  vec2 cell = floor((p - uMiddle) / uCell);
  vec4 sum = vec4(0.0);
  for (int y = 0; y < 6; y++) {
    for (int x = 0; x < 6; x++) {
      sum += at(uMiddle + (cell + (vec2(x, y) + 0.5) / 6.0) * uCell);
    }
  }
  o = sum / 36.0;`,
  "uniform vec2 uMiddle; uniform float uCell;",
);

export const pixelate: EffectPass = (env, input, p) => {
  const cell = num(p, "size") * env.scale;
  if (cell <= 1) return input;
  return apply(env, input, PIXELATE, { uMiddle: place(env, [0.5, 0.5]), uCell: cell });
};
