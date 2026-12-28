import { z } from "zod";
import { animated, ColorAnim, type NumberAnim, Vec2Anim } from "./animation.ts";
import { AssetIdSchema } from "./primitives.ts";

/**
 * Every effect a composition layer can carry. One table drives validation, the inspector and the
 * renderer, so an effect cannot be offered without parameters, or have parameters nobody checks.
 * Distances are composition pixels, angles degrees, amounts 0–1 unless the range says otherwise.
 */
export type EffectParam =
  | { kind: "number"; label: string; min: number; max: number; default: number; step?: number }
  | { kind: "color"; label: string; default: string }
  | { kind: "point"; label: string; default: [number, number] }
  | { kind: "choice"; label: string; options: readonly string[]; default: string }
  | { kind: "curve"; label: string }
  /** A file of the project. Without one the effect changes nothing. */
  | { kind: "asset"; label: string; asset: "look" };

const n = (label: string, min: number, max: number, value: number, step?: number) =>
  ({ kind: "number", label, min, max, default: value, ...(step && { step }) }) as const;
const c = (label: string, value: string) => ({ kind: "color", label, default: value }) as const;
/** Points are fractions of the composition: 0.5, 0.5 is the centre. */
const p = (label: string, x: number, y: number) =>
  ({ kind: "point", label, default: [x, y] as [number, number] }) as const;

export const EFFECTS = {
  blur: { label: "Gaussian blur", group: "Blur", params: { radius: n("Radius", 0, 500, 12) } },
  directionalBlur: {
    label: "Directional blur",
    group: "Blur",
    params: { length: n("Length", 0, 1000, 40), angle: n("Angle", -3600, 3600, 0) },
  },
  zoomBlur: {
    label: "Zoom blur",
    group: "Blur",
    params: { amount: n("Amount", 0, 1, 0.15, 0.01), center: p("Centre", 0.5, 0.5) },
  },
  glow: {
    label: "Glow",
    group: "Light",
    params: {
      threshold: n("Threshold", 0, 1, 0.5, 0.01),
      radius: n("Radius", 0, 500, 40),
      intensity: n("Intensity", 0, 10, 1, 0.05),
      tint: c("Tint", "#ffffff"),
    },
  },
  lightSweep: {
    label: "Light sweep",
    group: "Light",
    params: {
      position: n("Position", -1, 2, 0.5, 0.01),
      angle: n("Angle", -3600, 3600, 20),
      width: n("Width", 0, 2000, 160),
      softness: n("Softness", 0, 1, 0.7, 0.01),
      intensity: n("Intensity", 0, 10, 1, 0.05),
      color: c("Colour", "#ffffff"),
    },
  },
  lightLeak: {
    label: "Light leak",
    group: "Light",
    params: {
      amount: n("Amount", 0, 4, 0.8, 0.05),
      scale: n("Scale", 0.1, 10, 1, 0.05),
      evolution: n("Evolution", -1000, 1000, 0, 0.05),
      warm: c("Warm", "#ff7a2f"),
      cool: c("Cool", "#ff2f6d"),
      seed: n("Seed", 0, 1000, 0, 1),
    },
  },
  dropShadow: {
    label: "Drop shadow",
    group: "Style",
    params: {
      color: c("Colour", "#000000"),
      opacity: n("Opacity", 0, 1, 0.5, 0.01),
      angle: n("Angle", -3600, 3600, 90),
      distance: n("Distance", 0, 2000, 24),
      radius: n("Softness", 0, 500, 32),
    },
  },
  outline: {
    label: "Outline",
    group: "Style",
    params: { color: c("Colour", "#ffffff"), width: n("Width", 0, 100, 4) },
  },
  bevel: {
    label: "Bevel",
    group: "Style",
    params: {
      size: n("Size", 0, 200, 12),
      depth: n("Depth", 0, 10, 1, 0.05),
      angle: n("Light angle", -3600, 3600, 225),
      highlight: c("Highlight", "#ffffff"),
      shadow: c("Shadow", "#000000"),
    },
  },
  adjust: {
    label: "Colour balance",
    group: "Colour",
    params: {
      exposure: n("Exposure", -10, 10, 0, 0.05),
      contrast: n("Contrast", -1, 1, 0, 0.01),
      saturation: n("Saturation", -1, 1, 0, 0.01),
      hue: n("Hue", -3600, 3600, 0),
      temperature: n("Temperature", -1, 1, 0, 0.01),
      tint: n("Tint", -1, 1, 0, 0.01),
    },
  },
  levels: {
    label: "Levels",
    group: "Colour",
    params: {
      inBlack: n("Input black", 0, 1, 0, 0.01),
      inWhite: n("Input white", 0, 1, 1, 0.01),
      gamma: n("Gamma", 0.1, 10, 1, 0.01),
      outBlack: n("Output black", 0, 1, 0, 0.01),
      outWhite: n("Output white", 0, 1, 1, 0.01),
    },
  },
  curves: {
    label: "Curves",
    group: "Colour",
    params: {
      master: { kind: "curve", label: "RGB" },
      red: { kind: "curve", label: "Red" },
      green: { kind: "curve", label: "Green" },
      blue: { kind: "curve", label: "Blue" },
    },
  },
  look: {
    label: "Look",
    group: "Colour",
    params: {
      lut: { kind: "asset", label: "Look", asset: "look" },
      amount: n("Amount", 0, 1, 1, 0.01),
    },
  },
  gradientMap: {
    label: "Gradient map",
    group: "Colour",
    params: {
      dark: c("Shadows", "#0b1026"),
      mid: c("Midtones", "#a13d63"),
      light: c("Highlights", "#ffe3b3"),
      amount: n("Amount", 0, 1, 1, 0.01),
    },
  },
  turbulence: {
    label: "Turbulent displace",
    group: "Distort",
    params: {
      amount: n("Amount", 0, 1000, 40),
      size: n("Size", 1, 2000, 160),
      evolution: n("Evolution", -1000, 1000, 0, 0.05),
      detail: n("Detail", 1, 6, 2, 1),
      seed: n("Seed", 0, 1000, 0, 1),
    },
  },
  ripple: {
    label: "Ripple",
    group: "Distort",
    params: {
      amplitude: n("Amplitude", 0, 500, 16),
      wavelength: n("Wavelength", 2, 2000, 120),
      phase: n("Phase", -36000, 36000, 0),
      center: p("Centre", 0.5, 0.5),
    },
  },
  chromaticAberration: {
    label: "Chromatic aberration",
    group: "Distort",
    params: {
      amount: n("Amount", 0, 200, 8),
      angle: n("Angle", -3600, 3600, 0),
      mode: {
        kind: "choice",
        label: "Mode",
        options: ["radial", "linear"],
        default: "radial",
      },
    },
  },
  glitch: {
    label: "Glitch",
    group: "Distort",
    params: {
      amount: n("Amount", 0, 500, 40),
      slices: n("Slices", 1, 200, 24, 1),
      split: n("Colour split", 0, 200, 10),
      evolution: n("Evolution", -1000, 1000, 0, 1),
      seed: n("Seed", 0, 1000, 0, 1),
    },
  },
  grain: {
    label: "Film grain",
    group: "Finish",
    params: {
      amount: n("Amount", 0, 1, 0.12, 0.01),
      size: n("Size", 0.5, 20, 1.5, 0.1),
    },
  },
  vignette: {
    label: "Vignette",
    group: "Finish",
    params: {
      amount: n("Amount", 0, 1, 0.4, 0.01),
      radius: n("Radius", 0, 2, 0.75, 0.01),
      softness: n("Softness", 0, 1, 0.6, 0.01),
      color: c("Colour", "#000000"),
    },
  },
  innerShadow: {
    label: "Inner shadow",
    group: "Style",
    params: {
      color: c("Colour", "#000000"),
      opacity: n("Opacity", 0, 1, 0.55, 0.01),
      angle: n("Angle", -3600, 3600, 90),
      distance: n("Distance", 0, 2000, 10),
      radius: n("Softness", 0, 500, 18),
    },
  },
  innerGlow: {
    label: "Inner glow",
    group: "Style",
    params: {
      color: c("Colour", "#fff1d6"),
      intensity: n("Intensity", 0, 4, 0.9, 0.05),
      radius: n("Size", 0, 500, 24),
    },
  },
  longShadow: {
    label: "Long shadow",
    group: "Style",
    params: {
      color: c("Colour", "#000000"),
      opacity: n("Opacity", 0, 1, 0.35, 0.01),
      angle: n("Angle", -3600, 3600, 45),
      length: n("Length", 0, 2000, 140),
      fade: n("Fade", 0, 1, 1, 0.01),
    },
  },
  glass: {
    label: "Glass",
    group: "Style",
    params: {
      blur: n("Frost", 0, 200, 22),
      refraction: n("Refraction", 0, 300, 36),
      edge: n("Edge width", 1, 300, 34),
      tint: c("Tint", "#ffffff"),
      tintAmount: n("Tint amount", 0, 1, 0.08, 0.01),
      saturation: n("Saturation", -1, 1, 0.2, 0.01),
      rim: n("Rim light", 0, 2, 0.7, 0.05),
      angle: n("Light angle", -3600, 3600, 225),
    },
  },
  godRays: {
    label: "Light rays",
    group: "Light",
    params: {
      center: p("Source", 0.5, 0.25),
      length: n("Length", 0, 1, 0.55, 0.01),
      intensity: n("Intensity", 0, 10, 1.2, 0.05),
      threshold: n("Threshold", 0, 1, 0.55, 0.01),
      tint: c("Tint", "#ffe8c2"),
    },
  },
  lensFlare: {
    label: "Lens flare",
    group: "Generate",
    params: {
      center: p("Light", 0.28, 0.3),
      brightness: n("Brightness", 0, 4, 1, 0.05),
      size: n("Size", 0.1, 5, 1, 0.05),
      tint: c("Tint", "#ffd7a8"),
      blades: n("Aperture blades", 4, 12, 6, 1),
    },
  },
  colorField: {
    label: "Colour field",
    group: "Generate",
    params: {
      colorA: c("Colour 1", "#ff5c8a"),
      colorB: c("Colour 2", "#6d4aff"),
      colorC: c("Colour 3", "#14c8d4"),
      colorD: c("Colour 4", "#ffb057"),
      scale: n("Scale", 0.1, 10, 1, 0.05),
      speed: n("Speed", -10, 10, 0.35, 0.05),
      evolution: n("Evolution", -1000, 1000, 0, 0.05),
      seed: n("Seed", 0, 1000, 0, 1),
    },
  },
  bulge: {
    label: "Bulge",
    group: "Distort",
    params: {
      amount: n("Amount", -1, 1, 0.45, 0.01),
      radius: n("Radius", 1, 8000, 360),
      center: p("Centre", 0.5, 0.5),
    },
  },
  twirl: {
    label: "Twirl",
    group: "Distort",
    params: {
      angle: n("Angle", -3600, 3600, 90),
      radius: n("Radius", 1, 8000, 360),
      center: p("Centre", 0.5, 0.5),
    },
  },
  waveWarp: {
    label: "Wave warp",
    group: "Distort",
    params: {
      amplitude: n("Height", 0, 1000, 14),
      wavelength: n("Width", 2, 4000, 260),
      angle: n("Direction", -3600, 3600, 0),
      phase: n("Phase", -36000, 36000, 0),
      speed: n("Speed", -20, 20, 0.5, 0.05),
    },
  },
  mirror: {
    label: "Kaleidoscope",
    group: "Distort",
    params: {
      segments: n("Mirrors", 1, 32, 6, 1),
      angle: n("Angle", -3600, 3600, 0),
      center: p("Centre", 0.5, 0.5),
    },
  },
  pixelate: {
    label: "Pixelate",
    group: "Distort",
    params: { size: n("Block size", 1, 500, 14) },
  },
  posterize: {
    label: "Posterise",
    group: "Stylise",
    params: { levels: n("Levels", 2, 32, 5, 1) },
  },
  halftone: {
    label: "Halftone",
    group: "Stylise",
    params: {
      size: n("Dot spacing", 3, 200, 9, 0.5),
      angle: n("Angle", -3600, 3600, 45),
      mode: { kind: "choice", label: "Mode", options: ["color", "ink"], default: "color" },
      ink: c("Ink", "#15131f"),
      paper: c("Paper", "#f4efe4"),
    },
  },
  scanlines: {
    label: "Scanlines",
    group: "Stylise",
    params: {
      spacing: n("Spacing", 2, 100, 5, 0.5),
      strength: n("Strength", 0, 1, 0.3, 0.01),
      speed: n("Speed", -2000, 2000, 24),
    },
  },
  sharpen: {
    label: "Sharpen",
    group: "Finish",
    params: {
      amount: n("Amount", 0, 4, 0.45, 0.05),
      radius: n("Radius", 0.3, 20, 1.6, 0.1),
    },
  },
  colorWheels: {
    label: "Colour wheels",
    group: "Colour",
    params: {
      lift: c("Lift", "#5f8298"),
      liftAmount: n("Lift amount", 0, 1, 0.3, 0.01),
      gamma: c("Gamma", "#808080"),
      gammaAmount: n("Gamma amount", 0, 1, 0.3, 0.01),
      gain: c("Gain", "#a88a70"),
      gainAmount: n("Gain amount", 0, 1, 0.35, 0.01),
    },
  },
  chromaKey: {
    label: "Chroma key",
    group: "Colour",
    params: {
      key: c("Screen colour", "#00b140"),
      tolerance: n("Tolerance", 0, 1, 0.4, 0.01),
      softness: n("Softness", 0, 1, 0.2, 0.01),
      spill: n("Spill removal", 0, 1, 0.85, 0.01),
      edge: n("Edge softness", 0, 50, 1, 0.1),
    },
  },
  linearWipe: {
    label: "Linear wipe",
    group: "Transition",
    params: {
      progress: n("Progress", 0, 1, 0.5, 0.01),
      angle: n("Angle", -3600, 3600, 15),
      softness: n("Softness", 0, 2000, 80),
    },
  },
  radialWipe: {
    label: "Radial wipe",
    group: "Transition",
    params: {
      progress: n("Progress", 0, 1, 0.35, 0.01),
      angle: n("Start angle", -3600, 3600, -90),
      softness: n("Softness", 0, 180, 8),
      center: p("Centre", 0.5, 0.5),
    },
  },
  dissolve: {
    label: "Dissolve",
    group: "Transition",
    params: {
      progress: n("Progress", 0, 1, 0.4, 0.01),
      size: n("Grain", 2, 2000, 120),
      softness: n("Softness", 0, 1, 0.04, 0.01),
      edge: n("Edge glow", 0, 4, 1.4, 0.05),
      color: c("Edge colour", "#ff9a3c"),
      seed: n("Seed", 0, 1000, 0, 1),
    },
  },
} as const satisfies Record<
  string,
  { label: string; group: string; params: Record<string, EffectParam> }
>;

export type EffectType = keyof typeof EFFECTS;
export const EFFECT_TYPES = Object.keys(EFFECTS) as EffectType[];

/** Tone curve: points from 0,0 to 1,1 in ascending x. */
export const CurvePointsSchema = z
  .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
  .min(2)
  .max(16)
  .refine((pts) => pts.every((q, i) => i === 0 || q[0] > (pts[i - 1]?.[0] ?? -1)), {
    message: "Curve points must run from left to right",
  });
export type CurvePoints = z.infer<typeof CurvePointsSchema>;

const paramSchema = (param: EffectParam): z.ZodType => {
  switch (param.kind) {
    case "number":
      return animated(z.number().min(param.min).max(param.max));
    case "color":
      return ColorAnim;
    case "point":
      return Vec2Anim;
    case "choice":
      return z.enum(param.options as [string, ...string[]]);
    case "curve":
      return CurvePointsSchema;
    case "asset":
      return AssetIdSchema;
  }
};

export const EffectIdSchema = z.string().regex(/^e_[A-Za-z0-9]{6,32}$/);

type AnimOf<P extends EffectParam> = P extends { kind: "number" }
  ? z.infer<typeof NumberAnim>
  : P extends { kind: "color" }
    ? z.infer<typeof ColorAnim>
    : P extends { kind: "point" }
      ? z.infer<typeof Vec2Anim>
      : P extends { kind: "curve" }
        ? CurvePoints
        : string;

/** A value left out means its default, so effects can gain parameters without a migration. */
export type EffectOf<T extends EffectType> = {
  id: string;
  type: T;
  off?: boolean | undefined;
  params: {
    [K in keyof (typeof EFFECTS)[T]["params"]]?:
      | AnimOf<Extract<(typeof EFFECTS)[T]["params"][K], EffectParam>>
      | undefined;
  };
};
export type Effect = { [T in EffectType]: EffectOf<T> }[EffectType];

const variants = EFFECT_TYPES.map((type) =>
  z.strictObject({
    id: EffectIdSchema,
    type: z.literal(type),
    /** Switched off but kept. */
    off: z.boolean().optional(),
    params: z.strictObject(
      Object.fromEntries(
        Object.entries(EFFECTS[type].params).map(([key, param]) => [
          key,
          paramSchema(param).optional(),
        ]),
      ),
    ),
  }),
);
export const EffectSchema = z.discriminatedUnion(
  "type",
  variants as unknown as [(typeof variants)[number], ...typeof variants],
) as unknown as z.ZodType<Effect>;
