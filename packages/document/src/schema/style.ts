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
    color: ColorValueSchema,
    // border & effects
    borderWidth: z.number().min(0).max(64),
    borderStyle: z.enum(["none", "solid", "dashed", "dotted"]),
    borderColor: ColorValueSchema,
    borderRadius: RadiusValueSchema,
    boxShadow: z.union([tokenRef("shadow"), z.literal("none")]),
    opacity: z.number().min(0).max(1),
    objectFit: z.enum(["cover", "contain", "fill", "none"]),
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
