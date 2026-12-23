import type { CurvePoints } from "@rune/document";
import {
  ClampToEdgeWrapping,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  RGBAFormat,
  type Texture,
} from "three";
import { CURVE_SIZE, curveTable } from "../curves.ts";
import type { Gpu } from "../gpu/gpu.ts";
import { apply, color, type EffectPass, num, shader } from "./env.ts";

/** Colour work is done on the colour itself, not on its premultiplied form. */
const grade = (body: string, head = "") =>
  shader(
    `vec4 src = texelFetch(uTex, ivec2(p), 0);
  if (src.a <= 0.0) { o = src; return; }
  vec3 c = straight(src);
  ${body}
  o = vec4(clamp(c, 0.0, 1.0) * src.a, src.a);`,
    head,
  );

const ADJUST = grade(
  `c = toLinear(c) * exp2(uExposure);
  // Warm and cool, green and magenta, as light gains that keep brightness about the same.
  vec3 gain = vec3(1.0 + uTemperature * 0.35 + uTint * 0.12,
                   1.0 - uTint * 0.25,
                   1.0 - uTemperature * 0.35 + uTint * 0.12);
  c = toDisplay(c * gain / max(luma(gain), 1e-3));
  c = (c - 0.5) * (uContrast >= 0.0 ? 1.0 + uContrast * uContrast * 3.0 + uContrast : 1.0 + uContrast) + 0.5;
  c = clamp(c, 0.0, 1.0);
  c = mix(vec3(luma(c)), c, 1.0 + uSaturation);
  // Rotation about the grey axis keeps greys grey.
  vec3 k = vec3(0.57735);
  c = c * cos(uHue) + cross(k, c) * sin(uHue) + k * dot(k, c) * (1.0 - cos(uHue));`,
  "uniform float uExposure, uContrast, uSaturation, uHue, uTemperature, uTint;",
);

export const adjust: EffectPass = (env, input, p) =>
  apply(env, input, ADJUST, {
    uExposure: num(p, "exposure"),
    uContrast: num(p, "contrast"),
    uSaturation: num(p, "saturation"),
    uHue: (num(p, "hue") * Math.PI) / 180,
    uTemperature: num(p, "temperature"),
    uTint: num(p, "tint"),
  });

const LEVELS = grade(
  `c = clamp((c - uIn.x) / max(uIn.y - uIn.x, 1e-4), 0.0, 1.0);
  c = mix(vec3(uOut.x), vec3(uOut.y), pow(c, vec3(1.0 / uGamma)));`,
  "uniform vec2 uIn, uOut; uniform float uGamma;",
);

export const levels: EffectPass = (env, input, p) =>
  apply(env, input, LEVELS, {
    uIn: [num(p, "inBlack"), num(p, "inWhite")],
    uOut: [num(p, "outBlack"), num(p, "outWhite")],
    uGamma: num(p, "gamma"),
  });

const CURVES = grade(
  `vec3 x = clamp(c, 0.0, 1.0) * ${CURVE_SIZE - 1}.0 / ${CURVE_SIZE}.0 + 0.5 / ${CURVE_SIZE}.0;
  c = vec3(texture(uCurve, vec2(x.r, 0.5)).r,
           texture(uCurve, vec2(x.g, 0.5)).g,
           texture(uCurve, vec2(x.b, 0.5)).b);`,
  "uniform sampler2D uCurve;",
);

function lookup(gpu: Gpu, points: CurvePoints[]): Texture {
  const { tables } = gpu;
  const key = JSON.stringify(points);
  let texture = tables.get(key);
  if (texture) return texture;
  const [master, red, green, blue] = points as [CurvePoints, CurvePoints, CurvePoints, CurvePoints];
  const half = new Uint16Array(
    [...curveTable(master, red, green, blue)].map((v) => DataUtils.toHalfFloat(v)),
  );
  texture = new DataTexture(half, CURVE_SIZE, 1, RGBAFormat, HalfFloatType);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  tables.set(key, texture);
  if (tables.size > 64) {
    const [oldest, old] = tables.entries().next().value as [string, Texture];
    old.dispose();
    tables.delete(oldest);
  }
  return texture;
}

export const curves: EffectPass = (env, input, p) =>
  apply(env, input, CURVES, {
    uCurve: lookup(env.gpu, [p.master, p.red, p.green, p.blue] as CurvePoints[]),
  });

const MAP = grade(
  `float l = clamp(luma(c), 0.0, 1.0);
  vec3 m = l < 0.5 ? mix(uDark.rgb, uMid.rgb, l * 2.0) : mix(uMid.rgb, uLight.rgb, l * 2.0 - 1.0);
  c = mix(c, m, uAmount);`,
  "uniform vec4 uDark, uMid, uLight; uniform float uAmount;",
);

export const gradientMap: EffectPass = (env, input, p) =>
  apply(env, input, MAP, {
    uDark: color(p, "dark"),
    uMid: color(p, "mid"),
    uLight: color(p, "light"),
    uAmount: num(p, "amount"),
  });
