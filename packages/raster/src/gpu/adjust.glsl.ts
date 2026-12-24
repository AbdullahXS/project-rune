/** The adjustments of `../adjust.ts` for the graphics chip. A test holds one against the other. */
import { CURVE_SIZE } from "@rune/render/curves";
import {
  type Adjust,
  balanceGain,
  COLOUR_RANGES,
  contrastSlope,
  curvesTable,
  gradientTable,
  HUE_RANGES,
  hexToRgb,
  lutTable,
} from "../adjust.ts";

export interface Recipe {
  /** Statements that change `vec3 c`, clamped to 0–1 before and after. */
  body: string;
  head?: string;
  uniforms?: Record<string, number | number[] | Float32Array>;
  /** RGBA rows of floats, read with `uTable`. */
  table?: { data: Float32Array; width: number; height: number };
}

/** Read by hand: linear filtering of float textures is not there on every chip. */
const ROW = `
vec3 row(vec3 v) {
  vec3 at = clamp(v, 0.0, 1.0) * ${CURVE_SIZE - 1}.0;
  ivec3 i = ivec3(at);
  vec3 f = at - vec3(i);
  ivec3 j = min(i + 1, ${CURVE_SIZE - 1});
  return vec3(
    mix(texelFetch(uTable, ivec2(i.r, 0), 0).r, texelFetch(uTable, ivec2(j.r, 0), 0).r, f.r),
    mix(texelFetch(uTable, ivec2(i.g, 0), 0).g, texelFetch(uTable, ivec2(j.g, 0), 0).g, f.g),
    mix(texelFetch(uTable, ivec2(i.b, 0), 0).b, texelFetch(uTable, ivec2(j.b, 0), 0).b, f.b));
}`;
const HSL = `
float hueOf(vec3 c, float high, float d) {
  if (d <= 0.0) return 0.0;
  if (high == c.r) return mod((c.g - c.b) / d * 60.0 + 360.0, 360.0);
  return high == c.g ? (c.b - c.r) / d * 60.0 + 120.0 : (c.r - c.g) / d * 60.0 + 240.0;
}
vec3 fromHsl(float h, float s, float l) {
  float a = s * min(l, 1.0 - l);
  vec3 k = mod(vec3(0.0, 8.0, 4.0) + h / 30.0, 12.0);
  return l - a * max(vec3(-1.0), min(min(k - 3.0, 9.0 - k), 1.0));
}`;
const ORDER = `
float high = max(c.r, max(c.g, c.b));
float low = min(c.r, min(c.g, c.b));`;

export function recipe(a: Adjust): Recipe {
  switch (a.type) {
    case "levels": {
      const all = [a.rgb, a.red, a.green, a.blue];
      return {
        head: "uniform float uIn[8], uOut[8], uGamma[4];",
        body: `
for (int k = 3; k >= 0; k--) {
  for (int n = 0; n < 3; n++) {
    if (k > 0 && k != n + 1) continue;
    float t = clamp((c[n] - uIn[k * 2]) / max(uIn[k * 2 + 1] - uIn[k * 2], 1e-4), 0.0, 1.0);
    c[n] = mix(uOut[k * 2], uOut[k * 2 + 1], pow(t, 1.0 / uGamma[k]));
  }
}`,
        uniforms: {
          uIn: all.flatMap((l) => [l.inBlack, l.inWhite]),
          uOut: all.flatMap((l) => [l.outBlack, l.outWhite]),
          uGamma: all.map((l) => l.gamma),
        },
      };
    }
    case "curves":
      return {
        head: ROW,
        body: "c = row(c);",
        table: { data: curvesTable(a), width: CURVE_SIZE, height: 1 },
      };
    case "gradient-map":
      return {
        head: ROW,
        body: "c = row(vec3(luma(c)));",
        table: { data: gradientTable(a), width: CURVE_SIZE, height: 1 },
      };
    case "brightness":
      return {
        head: "uniform float uBright, uSlope;",
        body: `
c = uBright >= 0.0 ? c + (1.0 - c) * c * uBright * 2.0 : c * (1.0 + uBright * (1.0 - c));
c = (clamp(c, 0.0, 1.0) - 0.5) * uSlope + 0.5;`,
        uniforms: { uBright: a.brightness, uSlope: contrastSlope(a.contrast) },
      };
    case "exposure":
      return {
        head: "uniform float uGain, uOffset, uGamma;",
        body: "c = toDisplay(pow(max(toLinear(c) * uGain + uOffset, 0.0), vec3(1.0 / uGamma)));",
        uniforms: { uGain: 2 ** a.exposure, uOffset: a.offset, uGamma: a.gamma },
      };
    case "balance":
      return {
        head: "uniform vec3 uGain;",
        body: "c = toDisplay(toLinear(c) * uGain);",
        uniforms: { uGain: balanceGain(a.temperature, a.tint) },
      };
    case "hue": {
      const ranges = HUE_RANGES.map((n) => a[n]);
      return {
        head: `${HSL}\nuniform vec3 uMaster; uniform float uRange[18]; uniform float uColorize;`,
        body: `${ORDER}
float d = high - low;
float l = (high + low) / 2.0;
float s = d <= 0.0 ? 0.0 : d / max(1.0 - abs(2.0 * l - 1.0), 1e-6);
float h = hueOf(c, high, d);
float dl = uMaster.z;
if (uColorize > 0.5) {
  h = mod(uMaster.x + 360.0, 360.0);
  s = clamp(uMaster.y, 0.0, 1.0);
} else {
  float dh = uMaster.x;
  float ds = uMaster.y;
  if (d > 0.0) {
    int at = int(floor(h / 60.0));
    for (int k = at; k <= at + 1; k++) {
      float w = clamp((45.0 - abs(h - float(k) * 60.0)) / 30.0, 0.0, 1.0);
      int r = (k % 6) * 3;
      dh += uRange[r] * w;
      ds += uRange[r + 1] * w;
      dl += uRange[r + 2] * w * min(1.0, s * 4.0);
    }
  }
  h = mod(h + dh + 720.0, 360.0);
  s = clamp(s * (1.0 + max(-1.0, ds)), 0.0, 1.0);
}
l = dl >= 0.0 ? l + (1.0 - l) * min(1.0, dl) : l * (1.0 + max(-1.0, dl));
c = fromHsl(h, s, l);`,
        uniforms: {
          uMaster: [a.master.h, a.master.s, a.master.l],
          uRange: ranges.flatMap((r) => [r.h, r.s, r.l]),
          uColorize: a.colorize ? 1 : 0,
        },
      };
    }
    case "vibrance":
      return {
        head: "uniform float uVibrance, uSaturation;",
        body: `${ORDER}
float l = luma(c);
float skin = c.r > c.g && c.g > c.b ? 1.0 - 0.5 * clamp((c.r - c.b) * 2.0, 0.0, 1.0) : 1.0;
float k = (1.0 + uSaturation) * (1.0 + uVibrance * (1.0 - high + low) * (uVibrance > 0.0 ? skin : 1.0));
c = l + (c - l) * k;`,
        uniforms: { uVibrance: a.vibrance, uSaturation: a.saturation },
      };
    case "colour-balance":
      return {
        head: `${HSL}\nuniform vec3 uShadows, uMidtones, uHighlights; uniform float uKeep;`,
        body: `${ORDER}
float l = (high + low) / 2.0;
float a = clamp((0.333 - l) / 0.25 + 0.5, 0.0, 1.0) * 0.7;
float b = clamp((l - 0.667) / 0.25 + 0.5, 0.0, 1.0) * 0.7;
float m = clamp((l - 0.333) / 0.25 + 0.5, 0.0, 1.0) * clamp((0.667 - l) / 0.25 + 0.5, 0.0, 1.0) * 0.7;
c = clamp(c + uShadows * a + uMidtones * m + uHighlights * b, 0.0, 1.0);
if (uKeep > 0.5) {
  float top = max(c.r, max(c.g, c.b));
  float d = top - min(c.r, min(c.g, c.b));
  float n = top - d / 2.0;
  c = fromHsl(hueOf(c, top, d), d <= 0.0 ? 0.0 : min(1.0, d / max(1.0 - abs(2.0 * n - 1.0), 1e-6)), l);
}`,
        uniforms: {
          uShadows: a.shadows,
          uMidtones: a.midtones,
          uHighlights: a.highlights,
          uKeep: a.keepLight ? 1 : 0,
        },
      };
    case "mono":
      return {
        head: "uniform float uWeights[6]; uniform vec4 uTint;",
        body: `${ORDER}
float mid = c.r + c.g + c.b - high - low;
int primary = high == c.r ? 0 : high == c.g ? 2 : 4;
int secondary = low == c.b ? 1 : low == c.r ? 3 : 5;
float v = clamp(low + (high - mid) * uWeights[primary] + (mid - low) * uWeights[secondary], 0.0, 1.0);
c = v + (2.0 * uTint.rgb - 1.0) * (v - v * v) * 2.0 * uTint.a;`,
        uniforms: {
          uWeights: HUE_RANGES.map((n) => a[n]),
          uTint: [...(a.tint ? hexToRgb(a.tint) : [0, 0, 0]), a.tint ? a.tintAmount : 0],
        },
      };
    case "mixer": {
      const rows = a.mono ? [a.red, a.red, a.red] : [a.red, a.green, a.blue];
      return {
        head: "uniform vec4 uR, uG, uB;",
        body: "vec4 v = vec4(c, 1.0); c = vec3(dot(v, uR), dot(v, uG), dot(v, uB));",
        uniforms: {
          uR: [...(rows[0] as number[])],
          uG: [...(rows[1] as number[])],
          uB: [...(rows[2] as number[])],
        },
      };
    }
    case "selective":
      return {
        head: "uniform float uInk[36]; uniform float uAbsolute;",
        body: `${ORDER}
float mid = c.r + c.g + c.b - high - low;
float w[9];
for (int k = 0; k < 9; k++) w[k] = 0.0;
w[high == c.r ? 0 : high == c.g ? 2 : 4] = high - mid;
w[low == c.b ? 1 : low == c.r ? 3 : 5] = mid - low;
w[6] = max(0.0, low * 2.0 - 1.0);
w[7] = max(0.0, 1.0 - abs(high - 0.5) - abs(low - 0.5));
w[8] = max(0.0, 1.0 - high * 2.0);
vec3 sum = c;
for (int k = 0; k < 9; k++) {
  vec3 ink = vec3(uInk[k * 4], uInk[k * 4 + 1], uInk[k * 4 + 2]);
  float black = uInk[k * 4 + 3];
  vec3 delta = -(ink + black + ink * black) * (uAbsolute > 0.5 ? vec3(1.0) : 1.0 - c);
  sum += clamp(delta, -c, 1.0 - c) * w[k];
}
c = sum;`,
        uniforms: {
          uInk: COLOUR_RANGES.flatMap((n) => a[n]),
          uAbsolute: a.absolute ? 1 : 0,
        },
      };
    case "posterise":
      return {
        head: "uniform float uLevels;",
        // A hair above, because a value on a step can arrive a hair below it.
        body: "c = min(floor(c * uLevels + 1e-3), uLevels - 1.0) / (uLevels - 1.0);",
        uniforms: { uLevels: a.levels },
      };
    case "threshold":
      return {
        head: "uniform float uLevel;",
        body: "c = vec3(luma(c) >= uLevel - 1e-3 ? 1.0 : 0.0);",
        uniforms: { uLevel: a.level },
      };
    case "invert":
      return { body: "c = 1.0 - c;" };
    case "lut": {
      const { size: n } = a;
      const from = lutTable(a);
      const data = new Float32Array(n ** 3 * 4);
      for (let i = 0; i < n ** 3; i++) {
        data.set(from.subarray(i * 3, i * 3 + 3), i * 4);
        data[i * 4 + 3] = 1;
      }
      return {
        head: `
uniform vec3 uMin, uMax; uniform float uAmount; uniform int uSide;
vec3 cell(ivec3 p) { return texelFetch(uTable, ivec2(p.x + p.y * uSide, p.z), 0).rgb; }`,
        body: `
vec3 at = clamp((c - uMin) / max(uMax - uMin, 1e-6), 0.0, 1.0) * float(uSide - 1);
ivec3 i = min(ivec3(at), uSide - 2);
vec3 f = at - vec3(i);
ivec2 e = ivec2(0, 1);
vec3 p = mix(mix(cell(i), cell(i + e.yxx), f.x), mix(cell(i + e.xyx), cell(i + e.yyx), f.x), f.y);
vec3 q = mix(mix(cell(i + e.xxy), cell(i + e.yxy), f.x), mix(cell(i + e.xyy), cell(i + e.yyy), f.x), f.y);
c = mix(c, mix(p, q, f.z), uAmount);`,
        uniforms: { uMin: a.min, uMax: a.max, uAmount: a.amount, uSide: n },
        table: { data, width: n * n, height: n },
      };
    }
  }
}
