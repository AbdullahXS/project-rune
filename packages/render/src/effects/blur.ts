import { apply, type EffectPass, num, place, point, shader } from "./env.ts";
import { gaussian } from "./gaussian.ts";

export const blur: EffectPass = (env, input, p) => {
  // The radius is about two standard deviations, as in design tools.
  const sigma = (num(p, "radius") * env.scale) / 2;
  if (sigma < 0.15) return input;
  const out = gaussian(env.gpu, input, sigma);
  env.gpu.release(input);
  return out;
};

const TAPS = 32;

const DIRECTIONAL = shader(
  `vec4 sum = vec4(0.0);
  for (int i = 0; i < ${TAPS}; i++) sum += at(p + uStep * (float(i) - ${(TAPS - 1) / 2}));
  o = sum / ${TAPS}.0;`,
  "uniform vec2 uStep;",
);

/** A box blur along a line. Passes of shrinking length multiply their samples together. */
export const directionalBlur: EffectPass = (env, input, p) => {
  const length = num(p, "length") * env.scale;
  if (length < 0.5) return input;
  const angle = (num(p, "angle") * Math.PI) / 180;
  const dir = [Math.cos(angle), Math.sin(angle)] as const;
  let out = input;
  // Box of `length`, then boxes filling the gaps between its samples.
  for (let span = length; ; span /= TAPS) {
    const step = span / TAPS;
    out = apply(env, out, DIRECTIONAL, { uStep: [dir[0] * step, dir[1] * step] });
    if (step <= 1) return out;
  }
};

const ZOOM = shader(
  `vec4 sum = vec4(0.0);
  for (int i = 0; i < ${TAPS}; i++) {
    float k = 1.0 + uAmount * ((float(i) + 0.5) / ${TAPS}.0 - 0.5);
    sum += at(uCenter + (p - uCenter) * k);
  }
  o = sum / ${TAPS}.0;`,
  "uniform vec2 uCenter; uniform float uAmount;",
);

export const zoomBlur: EffectPass = (env, input, p) => {
  const amount = num(p, "amount");
  if (amount <= 0) return input;
  const center = place(env, point(p, "center"));
  const reach = Math.max(input.width, input.height);
  let out = input;
  for (let span = amount; ; span /= TAPS) {
    out = apply(env, out, ZOOM, { uCenter: center, uAmount: span });
    if ((span / TAPS) * reach <= 1.5) return out;
  }
};
