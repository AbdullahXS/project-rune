import {
  ClampToEdgeWrapping,
  Data3DTexture,
  DataTexture,
  DataUtils,
  HalfFloatType,
  NearestFilter,
  RGBAFormat,
  type Texture,
} from "three";
import type { Gpu } from "../gpu/gpu.ts";
import type { Lut } from "../look/cube.ts";
import { apply, type EffectPass, num, shader } from "./env.ts";

/** The same steps as `lookAt` in `../look/cube.ts`. */
const LOOK = shader(
  `vec4 src = texelFetch(uTex, ivec2(p), 0);
  if (src.a <= 0.0) { o = src; return; }
  vec3 c = clamp(straight(src), 0.0, 1.0);
  vec3 x = c;
  if (uSteps > 0) {
    vec3 y = clamp((x - uCurveMin) / (uCurveMax - uCurveMin), 0.0, 1.0) * float(uSteps - 1);
    ivec3 k = min(ivec3(y), uSteps - 2);
    vec3 f = y - vec3(k);
    x = vec3(
      mix(texelFetch(uCurve, ivec2(k.r, 0), 0).r, texelFetch(uCurve, ivec2(k.r + 1, 0), 0).r, f.r),
      mix(texelFetch(uCurve, ivec2(k.g, 0), 0).g, texelFetch(uCurve, ivec2(k.g + 1, 0), 0).g, f.g),
      mix(texelFetch(uCurve, ivec2(k.b, 0), 0).b, texelFetch(uCurve, ivec2(k.b + 1, 0), 0).b, f.b));
  }
  if (uCubeSize > 0) {
    vec3 y = clamp((x - uMin) / (uMax - uMin), 0.0, 1.0) * float(uCubeSize - 1);
    ivec3 k = min(ivec3(y), uCubeSize - 2);
    vec3 f = y - vec3(k);
    ivec3 one = f.r >= f.g
      ? (f.r >= f.b ? ivec3(1, 0, 0) : ivec3(0, 0, 1))
      : (f.g >= f.b ? ivec3(0, 1, 0) : ivec3(0, 0, 1));
    ivec3 two;
    if (f.r >= f.g) {
      if (f.g >= f.b) two = ivec3(1, 1, 0);
      else two = ivec3(1, 0, 1);
    } else {
      if (f.r >= f.b) two = ivec3(1, 1, 0);
      else two = ivec3(0, 1, 1);
    }
    float hi = max(f.r, max(f.g, f.b));
    float lo = min(f.r, min(f.g, f.b));
    float mid = f.r + f.g + f.b - hi - lo;
    x = (1.0 - hi) * texelFetch(uCube, k, 0).rgb
      + (hi - mid) * texelFetch(uCube, k + one, 0).rgb
      + (mid - lo) * texelFetch(uCube, k + two, 0).rgb
      + lo * texelFetch(uCube, k + 1, 0).rgb;
  }
  o = vec4(mix(c, clamp(x, 0.0, 1.0), uAmount) * src.a, src.a);`,
  `precision highp sampler3D;
uniform sampler3D uCube;
uniform sampler2D uCurve;
uniform int uCubeSize, uSteps;
uniform vec3 uMin, uMax, uCurveMin, uCurveMax;
uniform float uAmount;`,
);

const halves = (rgb: Float32Array) => {
  const out = new Uint16Array((rgb.length / 3) * 4);
  const one = DataUtils.toHalfFloat(1);
  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
    for (let c = 0; c < 3; c++) {
      // The largest number of this kind; looks for screens stay far below it.
      out[j + c] = DataUtils.toHalfFloat(Math.min(65504, Math.max(-65504, rgb[i + c] as number)));
    }
    out[j + 3] = one;
  }
  return out;
};

/** Looks on the chip at once: some megabytes at most. */
const KEPT = 12;

function texture(gpu: Gpu, key: string, make: () => Texture): Texture {
  const { tables } = gpu;
  let t = tables.get(key);
  if (t) return t;
  const mine = [...tables.keys()].filter((k) => k.startsWith("look:"));
  if (mine.length >= KEPT) {
    const [old] = mine as [string];
    tables.get(old)?.dispose();
    tables.delete(old);
  }
  t = make();
  t.type = HalfFloatType;
  t.format = RGBAFormat;
  t.minFilter = t.magFilter = NearestFilter;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  tables.set(key, t);
  return t;
}

/** A sampler must hold something even when its branch is not taken. */
const none = new Float32Array(3);

export const look: EffectPass = (env, input, p) => {
  const lut: { key: string; lut: Lut } | null = env.look?.(p.lut as string) ?? null;
  const amount = num(p, "amount");
  if (!lut || amount <= 0) return input;
  const { size, cube, curve, range, curveRange } = lut.lut;
  const side = size || 1;
  const steps = curve.length / 3;
  return apply(env, input, LOOK, {
    uCube: texture(env.gpu, `look:${lut.key}:cube`, () => {
      return new Data3DTexture(halves(size ? cube : none), side, side, side);
    }),
    uCurve: texture(env.gpu, `look:${lut.key}:curve`, () => {
      return new DataTexture(halves(steps ? curve : none), Math.max(1, steps), 1);
    }),
    uCubeSize: size,
    uSteps: steps,
    uMin: range.min,
    uMax: range.max,
    uCurveMin: curveRange.min,
    uCurveMax: curveRange.max,
    uAmount: amount,
  });
};
