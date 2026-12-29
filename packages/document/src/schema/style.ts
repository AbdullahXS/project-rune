import { z } from "zod";
import { ShadowLayerSchema } from "./dna.ts";
import {
  AssetIdSchema,
  ColorValueSchema,
  CurveSchema,
  DurationValueSchema,
  EasingValueSchema,
  GradientSchema,
  LengthSchema,
  RadiusValueSchema,
  SpaceValueSchema,
  tokenRef,
} from "./primitives.ts";

const BackgroundAssetSchema = z.strictObject({
  assetId: AssetIdSchema,
  size: z.enum(["cover", "contain", "auto"]).optional(),
  position: z.enum(["center", "top", "bottom", "left", "right"]).optional(),
  repeat: z.boolean().optional(),
});

// ── enums shared with the compiler (explicit allow-lists, never passthrough) ──
export const OVERFLOW_WRAP_VALUES = ["normal", "break-word", "anywhere"] as const;
export const WORD_BREAK_VALUES = ["normal", "break-all", "keep-all"] as const;
export const FONT_CAPS_VALUES = ["normal", "small-caps", "all-small-caps"] as const;
export const DECORATION_STYLE_VALUES = ["solid", "double", "dotted", "dashed", "wavy"] as const;
export const WHITE_SPACE_VALUES = ["normal", "nowrap", "pre-wrap"] as const;
export const TEXT_WRAP_VALUES = ["wrap", "balance", "pretty"] as const;
export const LIST_STYLE_TYPE_VALUES = ["none", "disc", "circle", "square", "decimal"] as const;
export const LIST_STYLE_POSITION_VALUES = ["inside", "outside"] as const;
export const ALIGN_CONTENT_VALUES = [
  "flex-start",
  "center",
  "flex-end",
  "space-between",
  "space-around",
  "space-evenly",
  "stretch",
] as const;
export const JUSTIFY_ITEMS_VALUES = ["start", "center", "end", "stretch"] as const;
export const JUSTIFY_SELF_VALUES = ["auto", "start", "center", "end", "stretch"] as const;
export const BORDER_STYLE_VALUES = ["none", "solid", "dashed", "dotted"] as const;
/** Properties a `transition` entry may animate. */
export const TRANSITION_PROPERTIES = [
  "opacity",
  "transform",
  "color",
  "background-color",
  "border-color",
  "box-shadow",
  "filter",
] as const;

const FrTrackSchema = z.strictObject({ fr: z.number().min(0.1).max(100) });
/** Non-negative length (tracks can't be negative) or `auto`. */
const TrackLengthSchema = z.union([
  z.number().min(0).max(10000),
  z.string().regex(/^(?:\d{1,5}(?:\.\d{1,3})?(?:px|%|rem|em|vw|vh|svh|dvh)|auto)$/),
]);
const GridTrackSchema = z.union([
  FrTrackSchema,
  TrackLengthSchema,
  z.strictObject({ min: TrackLengthSchema, max: z.union([FrTrackSchema, TrackLengthSchema]) }),
]);

const TransitionSchema = z.strictObject({
  property: z.enum(TRANSITION_PROPERTIES),
  duration: DurationValueSchema,
  easing: z.union([EasingValueSchema, CurveSchema]),
  delay: DurationValueSchema.optional(),
});

const TranslateSchema = z.union([
  z.number().min(-10000).max(10000),
  z.string().regex(/^-?\d{1,5}(?:\.\d{1,3})?(?:px|%|rem|em|vw|vh)$/),
]);
const TransformSchema = z.strictObject({
  translateX: TranslateSchema.optional(),
  translateY: TranslateSchema.optional(),
  scale: z.number().min(0.1).max(4).optional(),
  rotate: z.number().min(-360).max(360).optional(),
  flipX: z.boolean().optional(),
  flipY: z.boolean().optional(),
});

export const PIN_VALUES = ["start", "end", "both", "center", "scale"] as const;
/**
 * How a free element follows its parent's size. `left`, `top`, `width` and `height` stay plain
 * pixels, measured while the parent was `parentWidth` by `parentHeight`; the compiler turns them
 * into rules that follow the parent.
 */
const PinSchema = z.strictObject({
  x: z.enum(PIN_VALUES).optional(),
  y: z.enum(PIN_VALUES).optional(),
  parentWidth: z.number().min(1).max(100000),
  parentHeight: z.number().min(1).max(100000),
});

export const BLEND_MODE_VALUES = [
  "normal",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "color-dodge",
  "color-burn",
  "hard-light",
  "soft-light",
  "difference",
  "exclusion",
  "hue",
  "saturation",
  "color",
  "luminosity",
] as const;

const FilterSchema = z.strictObject({
  blur: z.number().min(0).max(200).optional(),
  brightness: z.number().min(0).max(3).optional(),
  contrast: z.number().min(0).max(3).optional(),
  saturate: z.number().min(0).max(3).optional(),
  grayscale: z.number().min(0).max(1).optional(),
  hueRotate: z.number().min(-360).max(360).optional(),
  /** A shadow that follows the drawn shape (letters, icons), not the box. */
  dropShadow: z
    .strictObject({
      x: z.number().min(-200).max(200),
      y: z.number().min(-200).max(200),
      blur: z.number().min(0).max(400),
      color: ColorValueSchema,
    })
    .optional(),
});

// ── fills ─────────────────────────────────────────────────────────────────────
export const PATTERN_VALUES = ["dots", "lines", "grid", "checks"] as const;

/** A background gradient. Unlike the shared one it may be conic and have its own centre. */
export const FillGradientSchema = z.strictObject({
  type: z.enum(["linear", "radial", "conic"]),
  angle: z.number().min(0).max(360).optional(),
  /** Centre of a radial or conic gradient, in percent of the box. */
  x: z.number().min(-100).max(200).optional(),
  y: z.number().min(-100).max(200).optional(),
  stops: GradientSchema.shape.stops,
});
export type FillGradient = z.infer<typeof FillGradientSchema>;

const layerState = {
  hidden: z.boolean().optional(),
  blend: z.enum(BLEND_MODE_VALUES).optional(),
};
const layerOpacity = { opacity: z.number().min(0).max(1).optional() };

/** One paint of an element's background. A picture has no opacity: CSS cannot fade one. */
export const BackgroundLayerSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("solid"),
    color: ColorValueSchema,
    ...layerOpacity,
    ...layerState,
  }),
  z.strictObject({
    type: z.literal("gradient"),
    gradient: FillGradientSchema,
    ...layerOpacity,
    ...layerState,
  }),
  z.strictObject({ type: z.literal("image"), ...BackgroundAssetSchema.shape, ...layerState }),
  z.strictObject({
    type: z.literal("pattern"),
    pattern: z.enum(PATTERN_VALUES),
    color: ColorValueSchema,
    /** Distance from one mark to the next, in pixels. */
    size: z.number().min(2).max(400),
    /** Line width, or the radius of a dot, in pixels. */
    weight: z.number().min(0.5).max(200),
    angle: z.number().min(0).max(360).optional(),
    ...layerOpacity,
    ...layerState,
  }),
]);
export type BackgroundLayer = z.infer<typeof BackgroundLayerSchema>;

const Percent = z.number().min(-100).max(200);
/** Masking by shape. All coordinates are percentages of the element's box. */
const ClipShapeSchema = z.discriminatedUnion("type", [
  /** Lifts a mask that a larger screen size has. */
  z.strictObject({ type: z.literal("none") }),
  z.strictObject({ type: z.literal("circle"), radius: Percent, x: Percent, y: Percent }),
  z.strictObject({
    type: z.literal("ellipse"),
    radiusX: Percent,
    radiusY: Percent,
    x: Percent,
    y: Percent,
  }),
  z.strictObject({
    type: z.literal("inset"),
    top: Percent,
    right: Percent,
    bottom: Percent,
    left: Percent,
    round: z.number().min(0).max(10000).optional(),
  }),
  z.strictObject({
    type: z.literal("polygon"),
    points: z
      .array(z.tuple([Percent, Percent]))
      .min(3)
      .max(64),
  }),
]);

const OwnShadowSchema = z
  .array(ShadowLayerSchema.extend({ hidden: z.boolean().optional() }))
  .min(1)
  .max(10);

/** OpenType features by meaning. A font without a feature simply ignores it. */
export const FontFeaturesSchema = z.strictObject({
  ligatures: z.boolean().optional(),
  rareLigatures: z.boolean().optional(),
  /** Figures of one width, for columns of numbers. */
  tabular: z.boolean().optional(),
  oldstyle: z.boolean().optional(),
  fractions: z.boolean().optional(),
  slashedZero: z.boolean().optional(),
  /** Stylistic sets 1 to 20. */
  sets: z.array(z.number().int().min(1).max(20)).min(1).max(20).optional(),
});
/** Axes of a variable font by their four letters, such as `wght`, `opsz` or `GRAD`. */
export const FontAxesSchema = z
  .record(z.string().regex(/^[A-Za-z][A-Za-z0-9]{3}$/), z.number().min(-10000).max(10000))
  .refine((axes) => Object.keys(axes).length <= 32, { message: "At most 32 axes" });
export type FontAxes = z.infer<typeof FontAxesSchema>;

export type FontFeatures = z.infer<typeof FontFeaturesSchema>;

/**
 * Every style property the editor, AI and compiler understand. Strict: unknown keys are rejected,
 * so neither AI output nor imported files can smuggle raw CSS in.
 */
export const StylePropsSchema = z
  .strictObject({
    // layout
    display: z.enum(["block", "flex", "grid", "inline", "inline-block", "inline-flex", "none"]),
    flexDirection: z.enum(["row", "column", "row-reverse", "column-reverse"]),
    flexWrap: z.enum(["nowrap", "wrap"]),
    justifyContent: z.enum([
      "flex-start",
      "center",
      "flex-end",
      "space-between",
      "space-around",
      "space-evenly",
    ]),
    alignItems: z.enum(["stretch", "flex-start", "center", "flex-end", "baseline"]),
    alignSelf: z.enum(["auto", "stretch", "flex-start", "center", "flex-end"]),
    flexGrow: z.number().min(0).max(100),
    flexShrink: z.number().min(0).max(100),
    gridColumns: z.number().int().min(1).max(24),
    gridColumnSpan: z.number().int().min(1).max(24),
    /** Structured tracks (max 12). When set it wins over `gridColumns` (the compiler emits only one). */
    gridTemplateColumns: z.array(GridTrackSchema).min(1).max(12),
    gridTemplateRows: z.array(GridTrackSchema).min(1).max(12),
    gridRowSpan: z.number().int().min(1).max(24),
    order: z.number().int().min(-99).max(99),
    alignContent: z.enum(ALIGN_CONTENT_VALUES),
    justifyItems: z.enum(JUSTIFY_ITEMS_VALUES),
    justifySelf: z.enum(JUSTIFY_SELF_VALUES),
    gap: SpaceValueSchema,
    rowGap: SpaceValueSchema,
    columnGap: SpaceValueSchema,
    // size
    width: LengthSchema,
    height: LengthSchema,
    minWidth: LengthSchema,
    minHeight: LengthSchema,
    maxWidth: LengthSchema,
    maxHeight: LengthSchema,
    aspectRatio: z.string().regex(/^(?:\d{1,4}\/\d{1,4}|auto)$/),
    // spacing
    paddingTop: SpaceValueSchema,
    paddingRight: SpaceValueSchema,
    paddingBottom: SpaceValueSchema,
    paddingLeft: SpaceValueSchema,
    marginTop: SpaceValueSchema,
    marginRight: SpaceValueSchema,
    marginBottom: SpaceValueSchema,
    marginLeft: SpaceValueSchema,
    // position
    position: z.enum(["static", "relative", "absolute", "sticky"]),
    top: LengthSchema,
    right: LengthSchema,
    bottom: LengthSchema,
    left: LengthSchema,
    pin: PinSchema,
    zIndex: z.number().int().min(-100).max(1000),
    /** Text beside this element runs around it, at this distance in pixels. */
    flowAround: z.union([
      z.strictObject({ distance: z.number().min(0).max(500) }),
      z.literal("none"),
    ]),
    overflow: z.enum(["visible", "hidden", "auto", "clip"]),
    // background
    backgroundColor: ColorValueSchema,
    backgroundGradient: GradientSchema,
    backgroundAsset: BackgroundAssetSchema,
    /**
     * Paints above `backgroundColor`, the first on top. When set it replaces `backgroundGradient`
     * and `backgroundAsset`; an empty list means no paints.
     */
    backgroundLayers: z.array(BackgroundLayerSchema).max(8),
    // typography (font family only via tokens: keeps the brand consistent)
    fontFamily: tokenRef("font"),
    textStyle: tokenRef("text"),
    fontSize: z.number().min(6).max(400),
    fontWeight: z.number().int().min(100).max(900).multipleOf(100),
    lineHeight: z.number().min(0.5).max(4),
    letterSpacing: z.number().min(-0.2).max(1),
    /** `start` and `end` follow the writing direction of the text. */
    textAlign: z.enum(["left", "center", "right", "justify", "start", "end"]),
    /** Which way the text runs; `auto` goes by its first letter. Elements inside inherit it. */
    direction: z.enum(["auto", "ltr", "rtl"]),
    textTransform: z.enum(["none", "uppercase", "lowercase", "capitalize"]),
    textDecoration: z.enum(["none", "underline", "line-through"]),
    fontStyle: z.enum(["normal", "italic"]),
    overflowWrap: z.enum(OVERFLOW_WRAP_VALUES),
    wordBreak: z.enum(WORD_BREAK_VALUES),
    whiteSpace: z.enum(WHITE_SPACE_VALUES),
    textWrap: z.enum(TEXT_WRAP_VALUES),
    listStyleType: z.enum(LIST_STYLE_TYPE_VALUES),
    listStylePosition: z.enum(LIST_STYLE_POSITION_VALUES),
    fontCaps: z.enum(FONT_CAPS_VALUES),
    decorationStyle: z.enum(DECORATION_STYLE_VALUES),
    /** Thickness and distance of an underline, in em, so they follow the size. */
    decorationThickness: z.number().min(0.01).max(1),
    decorationOffset: z.number().min(-0.5).max(1),
    decorationColor: ColorValueSchema,
    fontFeatures: FontFeaturesSchema,
    fontAxes: FontAxesSchema,
    /** Space between the lines a person ended with Enter, in em. */
    paragraphSpacing: z.number().min(0).max(5),
    /** Newspaper columns of one text; the distance between them is `columnGap`. */
    textColumns: z.number().int().min(1).max(6),
    /** Cut off with an ellipsis after this many lines. */
    lineClamp: z.number().int().min(1).max(50),
    /** Drawn on the edge of the letters. */
    textStroke: z.strictObject({ width: z.number().min(0).max(40), color: ColorValueSchema }),
    /** Fills the letters instead of `color`. */
    textGradient: z.union([GradientSchema, z.literal("none")]),
    color: ColorValueSchema,
    // border & effects
    borderWidth: z.number().min(0).max(64),
    borderStyle: z.enum(BORDER_STYLE_VALUES),
    borderColor: ColorValueSchema,
    borderRadius: RadiusValueSchema,
    // per-side / per-corner longhands override the shorthands above
    borderTopWidth: z.number().min(0).max(64),
    borderRightWidth: z.number().min(0).max(64),
    borderBottomWidth: z.number().min(0).max(64),
    borderLeftWidth: z.number().min(0).max(64),
    borderTopStyle: z.enum(BORDER_STYLE_VALUES),
    borderRightStyle: z.enum(BORDER_STYLE_VALUES),
    borderBottomStyle: z.enum(BORDER_STYLE_VALUES),
    borderLeftStyle: z.enum(BORDER_STYLE_VALUES),
    borderTopColor: ColorValueSchema,
    borderRightColor: ColorValueSchema,
    borderBottomColor: ColorValueSchema,
    borderLeftColor: ColorValueSchema,
    borderTopLeftRadius: RadiusValueSchema,
    borderTopRightRadius: RadiusValueSchema,
    borderBottomRightRadius: RadiusValueSchema,
    borderBottomLeftRadius: RadiusValueSchema,
    /** A line around the box that takes no space: a stroke centred on the edge or outside it. */
    outlineWidth: z.number().min(0).max(64),
    outlineStyle: z.enum(BORDER_STYLE_VALUES),
    outlineColor: ColorValueSchema,
    outlineOffset: z.number().min(-64).max(200),
    /** A brand shadow, none, or layers of the element's own. */
    boxShadow: z.union([tokenRef("shadow"), z.literal("none"), OwnShadowSchema]),
    opacity: z.number().min(0).max(1),
    /** Static transitions (max 8). The page stylesheet disables them under prefers-reduced-motion. */
    transition: z.array(TransitionSchema).min(1).max(8),
    transform: TransformSchema,
    objectFit: z.enum(["cover", "contain", "fill", "none"]),
    /** Focal point for cropped images, in percent. */
    objectPosition: z.strictObject({
      x: z.number().min(0).max(100),
      y: z.number().min(0).max(100),
    }),
    filter: FilterSchema,
    backdropBlur: z.number().min(0).max(200),
    mixBlendMode: z.enum(BLEND_MODE_VALUES),
    clipShape: ClipShapeSchema,
    /** Effects switched off in the editor, kept to be switched on again. Never drawn. */
    hiddenEffects: z.strictObject({
      filter: FilterSchema.optional(),
      backdropBlur: z.number().min(0).max(200).optional(),
      clipShape: ClipShapeSchema.optional(),
    }),
  })
  .partial();

export type StyleProps = z.infer<typeof StylePropsSchema>;
export type StyleKey = keyof StyleProps;
export const STYLE_KEYS = Object.keys(StylePropsSchema.shape) as StyleKey[];

/** What a visitor does to an element. Later ones win when several apply at once. */
export const STYLE_STATES = ["hover", "focus", "pressed", "disabled"] as const;
export type StyleState = (typeof STYLE_STATES)[number];
/** The paints above the background colour, top first, whichever property holds them. */
export function backgroundLayersOf(style: StyleProps): BackgroundLayer[] {
  if (style.backgroundLayers) return style.backgroundLayers;
  return [
    ...(style.backgroundGradient
      ? [{ type: "gradient" as const, gradient: style.backgroundGradient }]
      : []),
    ...(style.backgroundAsset ? [{ type: "image" as const, ...style.backgroundAsset }] : []),
  ];
}

/** Pictures a style refers to, hidden paints included. */
export const styleAssetIds = (style: StyleProps | undefined): string[] => [
  ...(style?.backgroundAsset ? [style.backgroundAsset.assetId] : []),
  ...(style?.backgroundLayers ?? []).flatMap((l) => (l.type === "image" ? [l.assetId] : [])),
];

export const STYLE_TARGETS = ["base", "tablet", "mobile", ...STYLE_STATES] as const;
export type StyleTarget = (typeof STYLE_TARGETS)[number];

/** Desktop-first: `base` applies everywhere; `tablet`/`mobile` override below their breakpoints. */
export const StyleSetSchema = z.strictObject({
  base: StylePropsSchema,
  tablet: StylePropsSchema.optional(),
  mobile: StylePropsSchema.optional(),
  hover: StylePropsSchema.optional(),
  /** Keyboard focus only, so a click never shows it. */
  focus: StylePropsSchema.optional(),
  pressed: StylePropsSchema.optional(),
  disabled: StylePropsSchema.optional(),
});
export type StyleSet = z.infer<typeof StyleSetSchema>;

/** How far a movement goes, as a share of what the project's intensity gives it. */
const StrengthSchema = z.number().min(0.25).max(3);

export const MotionSpecSchema = z.strictObject({
  entrance: z
    .strictObject({
      preset: z.enum(["fade", "rise", "drop", "slide-left", "slide-right", "scale", "blur"]),
      duration: DurationValueSchema.optional(),
      delay: z.number().int().min(0).max(5000).optional(),
      easing: EasingValueSchema.optional(),
      stagger: z.number().int().min(0).max(1000).optional(),
      strength: StrengthSchema.optional(),
    })
    .optional(),
  hover: z
    .strictObject({
      preset: z.enum(["lift", "grow", "shrink", "glow", "tilt", "brighten"]),
      duration: DurationValueSchema.optional(),
      easing: EasingValueSchema.optional(),
      strength: StrengthSchema.optional(),
    })
    .optional(),
  scroll: z
    .strictObject({
      preset: z.enum(["parallax", "reveal", "fade-through"]),
      intensity: z.number().min(0).max(1),
    })
    .optional(),
  loop: z
    .strictObject({
      preset: z.enum(["float", "pulse", "spin", "sway"]),
      duration: DurationValueSchema.optional(),
      strength: StrengthSchema.optional(),
    })
    .optional(),
});
export type MotionSpec = z.infer<typeof MotionSpecSchema>;
