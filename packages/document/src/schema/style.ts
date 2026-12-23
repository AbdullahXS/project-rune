import { z } from "zod";
import {
  AssetIdSchema,
  ColorValueSchema,
  DurationValueSchema,
  EasingValueSchema,
  LengthSchema,
  RadiusValueSchema,
  SpaceValueSchema,
  tokenRef,
} from "./primitives.ts";

const GradientSchema = z.strictObject({
  type: z.enum(["linear", "radial"]),
  angle: z.number().min(0).max(360).optional(),
  stops: z
    .array(z.strictObject({ color: ColorValueSchema, at: z.number().min(0).max(100) }))
    .min(2)
    .max(8),
});

const BackgroundAssetSchema = z.strictObject({
  assetId: AssetIdSchema,
  size: z.enum(["cover", "contain", "auto"]).optional(),
  position: z.enum(["center", "top", "bottom", "left", "right"]).optional(),
  repeat: z.boolean().optional(),
});

// ── enums shared with the compiler (explicit allow-lists, never passthrough) ──
export const OVERFLOW_WRAP_VALUES = ["normal", "break-word", "anywhere"] as const;
export const WORD_BREAK_VALUES = ["normal", "break-all", "keep-all"] as const;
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
  easing: EasingValueSchema,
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
});

const Percent = z.number().min(-100).max(200);
/** Masking by shape. All coordinates are percentages of the element's box. */
const ClipShapeSchema = z.discriminatedUnion("type", [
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
    zIndex: z.number().int().min(-100).max(1000),
    overflow: z.enum(["visible", "hidden", "auto", "clip"]),
    // background
    backgroundColor: ColorValueSchema,
    backgroundGradient: GradientSchema,
    backgroundAsset: BackgroundAssetSchema,
    // typography (font family only via tokens: keeps the brand consistent)
    fontFamily: tokenRef("font"),
    textStyle: tokenRef("text"),
    fontSize: z.number().min(6).max(400),
    fontWeight: z.number().int().min(100).max(900).multipleOf(100),
    lineHeight: z.number().min(0.5).max(4),
    letterSpacing: z.number().min(-0.2).max(1),
    textAlign: z.enum(["left", "center", "right", "justify"]),
    textTransform: z.enum(["none", "uppercase", "lowercase", "capitalize"]),
    textDecoration: z.enum(["none", "underline", "line-through"]),
    fontStyle: z.enum(["normal", "italic"]),
    overflowWrap: z.enum(OVERFLOW_WRAP_VALUES),
    wordBreak: z.enum(WORD_BREAK_VALUES),
    whiteSpace: z.enum(WHITE_SPACE_VALUES),
    textWrap: z.enum(TEXT_WRAP_VALUES),
    listStyleType: z.enum(LIST_STYLE_TYPE_VALUES),
    listStylePosition: z.enum(LIST_STYLE_POSITION_VALUES),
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
    boxShadow: z.union([tokenRef("shadow"), z.literal("none")]),
    opacity: z.number().min(0).max(1),
    /** Static transitions (max 4). The page stylesheet disables them under prefers-reduced-motion. */
    transition: z.array(TransitionSchema).min(1).max(4),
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
  })
  .partial();

export type StyleProps = z.infer<typeof StylePropsSchema>;
export type StyleKey = keyof StyleProps;
export const STYLE_KEYS = Object.keys(StylePropsSchema.shape) as StyleKey[];

export const STYLE_TARGETS = ["base", "tablet", "mobile", "hover"] as const;
export type StyleTarget = (typeof STYLE_TARGETS)[number];

/** Desktop-first: `base` applies everywhere; `tablet`/`mobile` override below their breakpoints. */
export const StyleSetSchema = z.strictObject({
  base: StylePropsSchema,
  tablet: StylePropsSchema.optional(),
  mobile: StylePropsSchema.optional(),
  hover: StylePropsSchema.optional(),
});
export type StyleSet = z.infer<typeof StyleSetSchema>;

export const MotionSpecSchema = z.strictObject({
  entrance: z
    .strictObject({
      preset: z.enum(["fade", "rise", "drop", "slide-left", "slide-right", "scale", "blur"]),
      duration: DurationValueSchema.optional(),
      delay: z.number().int().min(0).max(5000).optional(),
      easing: EasingValueSchema.optional(),
      stagger: z.number().int().min(0).max(1000).optional(),
    })
    .optional(),
  hover: z
    .strictObject({
      preset: z.enum(["lift", "grow", "shrink", "glow", "tilt", "brighten"]),
      duration: DurationValueSchema.optional(),
      easing: EasingValueSchema.optional(),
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
    })
    .optional(),
});
export type MotionSpec = z.infer<typeof MotionSpecSchema>;
