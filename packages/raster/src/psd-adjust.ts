/** Adjustments between Photoshop's file format and ours. */
import type { AdjustmentLayer, CMYK, ColorBalanceValues } from "ag-psd";
import {
  type Adjust,
  balanceGain,
  COLOUR_RANGES,
  HUE_RANGES,
  hexToRgb,
  neutral,
  parseCube,
  toDisplay,
  toLinear,
} from "./adjust.ts";

const limit = (v: number | undefined, low: number, high: number) =>
  Number.isFinite(v) ? Math.max(low, Math.min(high, v as number)) : 0;
const part = (v: number | undefined, whole = 100) => limit((v ?? 0) / whole, -1, 1);
const unit = (v: number, whole = 255) => limit(v / whole, 0, 1);
const hexOf = (c: object | undefined): string => {
  const { r = 0, g = 0, b = 0 } = (c ?? {}) as { r?: number; g?: number; b?: number };
  const two = (v: number) =>
    Math.round(limit(v, 0, 255))
      .toString(16)
      .padStart(2, "0");
  return `#${two(r)}${two(g)}${two(b)}`;
};
const trio = (v: ColorBalanceValues | undefined): [number, number, number] => [
  part(v?.cyanRed),
  part(v?.magentaGreen),
  part(v?.yellowBlue),
];

/** Null when there is nothing here that does the same. */
export function fromPsd(a: AdjustmentLayer): Adjust | null {
  switch (a.type) {
    case "levels": {
      const out = neutral("levels") as Extract<Adjust, { type: "levels" }>;
      for (const [i, name] of (["rgb", "red", "green", "blue"] as const).entries()) {
        const c = a.channels?.[i];
        if (!c) continue;
        out[name] = {
          inBlack: unit(c.shadowInput),
          inWhite: unit(c.highlightInput),
          gamma: limit(c.midtoneInput, 0.1, 9.99) || 1,
          outBlack: unit(c.shadowOutput),
          outWhite: unit(c.highlightOutput),
        };
      }
      return out;
    }
    case "curves": {
      const out = neutral("curves") as Extract<Adjust, { type: "curves" }>;
      for (const [i, name] of (["rgb", "red", "green", "blue"] as const).entries()) {
        const points = a.channels?.[i];
        if (!points || points.length < 2) continue;
        out[name] = points
          .slice(0, 32)
          .map((p): [number, number] => [unit(p.input), unit(p.output)]);
      }
      return out;
    }
    case "brightness/contrast":
      return {
        type: "brightness",
        brightness: part(a.brightness, 150),
        contrast: part(a.contrast),
      };
    case "exposure":
      return {
        type: "exposure",
        exposure: limit(a.exposure, -10, 10),
        offset: limit(a.offset, -0.5, 0.5),
        gamma: limit(a.gamma ?? 1, 0.1, 9.99) || 1,
      };
    case "vibrance":
      return { type: "vibrance", vibrance: part(a.vibrance), saturation: part(a.saturation) };
    case "hue/saturation": {
      const out = neutral("hue") as Extract<Adjust, { type: "hue" }>;
      const hsl = (c: { hue: number; saturation: number; lightness: number }) => ({
        h: limit(((c.hue + 540) % 360) - 180, -180, 180),
        s: part(c.saturation),
        l: part(c.lightness),
      });
      if (a.colorize && a.colorization)
        return { ...out, colorize: true, master: hsl(a.colorization) };
      if (a.master) out.master = hsl(a.master);
      for (const name of HUE_RANGES) {
        const c = a[name];
        if (c) out[name] = hsl(c);
      }
      return out;
    }
    case "color balance":
      return {
        type: "colour-balance",
        shadows: trio(a.shadows),
        midtones: trio(a.midtones),
        highlights: trio(a.highlights),
        keepLight: a.preserveLuminosity ?? true,
      };
    case "black & white": {
      const out = neutral("mono") as Extract<Adjust, { type: "mono" }>;
      for (const name of HUE_RANGES) out[name] = limit((a[name] ?? 0) / 100, -2, 3);
      if (a.useTint) out.tint = hexOf(a.tintColor);
      return out;
    }
    case "channel mixer": {
      const row = (
        c: { red: number; green: number; blue: number; constant: number } | undefined,
        or: [number, number, number, number],
      ): [number, number, number, number] =>
        c
          ? [
              limit(c.red / 100, -2, 2),
              limit(c.green / 100, -2, 2),
              limit(c.blue / 100, -2, 2),
              limit(c.constant / 100, -2, 2),
            ]
          : or;
      return {
        type: "mixer",
        red: row(a.monochrome ? a.gray : a.red, [1, 0, 0, 0]),
        green: row(a.green, [0, 1, 0, 0]),
        blue: row(a.blue, [0, 0, 1, 0]),
        mono: a.monochrome ?? false,
      };
    }
    case "selective color": {
      const out = neutral("selective") as Extract<Adjust, { type: "selective" }>;
      for (const name of COLOUR_RANGES) {
        const c = a[name];
        if (c) out[name] = [part(c.c), part(c.m), part(c.y), part(c.k)];
      }
      return { ...out, absolute: a.mode === "absolute" };
    }
    case "gradient map": {
      if (a.gradientType === "noise" || !a.colorStops || a.colorStops.length < 2) return null;
      return {
        type: "gradient-map",
        stops: a.colorStops
          .slice(0, 16)
          .map((s) => ({ at: unit(s.location, 1), color: hexOf(s.color) })),
        reverse: a.reverse ?? false,
      };
    }
    case "posterize":
      return { type: "posterise", levels: Math.round(limit(a.levels ?? 4, 2, 255)) || 4 };
    case "threshold":
      return { type: "threshold", level: unit(a.level ?? 128) };
    case "invert":
      return { type: "invert" };
    case "color lookup": {
      if (a.lutFormat !== "cube" || !a.lut3DFileData) return null;
      const made = parseCube(new TextDecoder().decode(a.lut3DFileData), a.name ?? "Table");
      return "error" in made ? null : made;
    }
    default:
      return null;
  }
}

const whole = (v: number, by = 100) => Math.round(v * by);
const cmyk = (v: readonly number[]): CMYK => ({
  c: whole(v[0] ?? 0),
  m: whole(v[1] ?? 0),
  y: whole(v[2] ?? 0),
  k: whole(v[3] ?? 0),
});
const balance = (v: readonly number[]): ColorBalanceValues => ({
  cyanRed: whole(v[0] ?? 0),
  magentaGreen: whole(v[1] ?? 0),
  yellowBlue: whole(v[2] ?? 0),
});
const rgb = (color: string) => {
  const [r, g, b] = hexToRgb(color).map((v) => Math.round(v * 255));
  return { r: r as number, g: g as number, b: b as number };
};
/** Where Photoshop's six ranges of hue begin and end. */
const SPAN = (i: number) => ({
  a: (i * 60 + 315) % 360,
  b: (i * 60 + 345) % 360,
  c: (i * 60 + 15) % 360,
  d: (i * 60 + 45) % 360,
});

/** Null when Photoshop has nothing that does the same. */
export function toPsd(a: Adjust): AdjustmentLayer | null {
  switch (a.type) {
    case "levels":
      return {
        type: "levels",
        channels: [a.rgb, a.red, a.green, a.blue].map((l) => ({
          shadowInput: whole(l.inBlack, 255),
          highlightInput: whole(l.inWhite, 255),
          shadowOutput: whole(l.outBlack, 255),
          highlightOutput: whole(l.outWhite, 255),
          midtoneInput: l.gamma,
        })),
      };
    case "curves":
      return {
        type: "curves",
        channels: [a.rgb, a.red, a.green, a.blue].map((points) =>
          // Photoshop takes up to nineteen points.
          points.slice(0, 19).map(([x, y]) => ({ input: whole(x, 255), output: whole(y, 255) })),
        ),
      };
    case "balance": {
      const steps = Array.from({ length: 17 }, (_, i) => i / 16);
      const line = [0, 255].map((v) => ({ input: v, output: v }));
      return {
        type: "curves",
        channels: [
          line,
          ...balanceGain(a.temperature, a.tint).map((k) =>
            steps.map((v) => ({
              input: whole(v, 255),
              output: whole(Math.min(1, toDisplay(toLinear(v) * k)), 255),
            })),
          ),
        ],
      };
    }
    case "brightness":
      return {
        type: "brightness/contrast",
        brightness: whole(a.brightness, 150),
        contrast: whole(a.contrast),
        meanValue: 127,
        useLegacy: false,
        labColorOnly: false,
        auto: false,
      };
    case "exposure":
      return { type: "exposure", exposure: a.exposure, offset: a.offset, gamma: a.gamma };
    case "vibrance":
      return { type: "vibrance", vibrance: whole(a.vibrance), saturation: whole(a.saturation) };
    case "hue": {
      const hsl = (c: { h: number; s: number; l: number }) => ({
        hue: Math.round(c.h),
        saturation: whole(c.s),
        lightness: whole(c.l),
      });
      return {
        type: "hue/saturation",
        ...(a.colorize && {
          colorize: true,
          colorization: { ...hsl(a.master), hue: (Math.round(a.master.h) + 360) % 360 },
        }),
        master: a.colorize ? { hue: 0, saturation: 0, lightness: 0 } : hsl(a.master),
        ...Object.fromEntries(HUE_RANGES.map((n, i) => [n, { ...SPAN(i), ...hsl(a[n]) }])),
      };
    }
    case "colour-balance":
      return {
        type: "color balance",
        shadows: balance(a.shadows),
        midtones: balance(a.midtones),
        highlights: balance(a.highlights),
        preserveLuminosity: a.keepLight,
      };
    case "mono":
      return {
        type: "black & white",
        ...Object.fromEntries(HUE_RANGES.map((n) => [n, whole(a[n])])),
        useTint: a.tint !== null,
        tintColor: rgb(a.tint ?? "#e1d3b3"),
      };
    case "mixer": {
      const row = ([red, green, blue, constant]: readonly number[]) => ({
        red: whole(red ?? 0),
        green: whole(green ?? 0),
        blue: whole(blue ?? 0),
        constant: whole(constant ?? 0),
      });
      return a.mono
        ? { type: "channel mixer", monochrome: true, gray: row(a.red) }
        : {
            type: "channel mixer",
            monochrome: false,
            red: row(a.red),
            green: row(a.green),
            blue: row(a.blue),
          };
    }
    case "selective":
      return {
        type: "selective color",
        mode: a.absolute ? "absolute" : "relative",
        ...Object.fromEntries(COLOUR_RANGES.map((n) => [n, cmyk(a[n])])),
      };
    case "gradient-map":
      return {
        type: "gradient map",
        gradientType: "solid",
        reverse: a.reverse,
        dither: false,
        smoothness: 0,
        colorStops: [...a.stops]
          .sort((p, q) => p.at - q.at)
          .map((s) => ({ location: s.at, midpoint: 0.5, color: rgb(s.color) })),
        opacityStops: [0, 1].map((location) => ({ location, midpoint: 0.5, opacity: 1 })),
      };
    case "posterise":
      return { type: "posterize", levels: a.levels };
    case "threshold":
      return { type: "threshold", level: Math.max(1, whole(a.level, 255)) };
    case "invert":
      return { type: "invert" };
    case "lut":
      return null;
  }
}
