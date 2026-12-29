import { z } from "zod";

/** Token groups. A token path is `<group>.<key>`, resolved against `dna[group][key]`. */
export const TOKEN_GROUPS = [
  "color",
  "space",
  "radius",
  "shadow",
  "font",
  "text",
  "duration",
  "easing",
] as const;
export type TokenGroup = (typeof TOKEN_GROUPS)[number];

const KEY_PATTERN = "[a-zA-Z][a-zA-Z0-9_-]{0,47}";

/** Key used inside token groups and other user-named maps. */
export const TokenKeySchema = z.string().regex(new RegExp(`^${KEY_PATTERN}$`));

export const TokenPathSchema = z
  .string()
  .regex(new RegExp(`^(?:${TOKEN_GROUPS.join("|")})\\.${KEY_PATTERN}$`));

/** `{ token: "color.accent" }` restricted to one group, so a colour property can't take a spacing token. */
export const tokenRef = <G extends TokenGroup>(group: G) =>
  z.strictObject({ token: z.string().regex(new RegExp(`^${group}\\.${KEY_PATTERN}$`)) });

export type TokenRef = { token: string };

// ── identifiers ───────────────────────────────────────────────────────────────
export const NodeIdSchema = z.string().regex(/^n_[A-Za-z0-9]{6,32}$/);
export const PageIdSchema = z.string().regex(/^p_[A-Za-z0-9]{6,32}$/);
export const AssetIdSchema = z.string().regex(/^a_[A-Za-z0-9]{6,32}$/);
export const DocIdSchema = z.string().regex(/^d_[A-Za-z0-9]{6,32}$/);
export const ComponentIdSchema = z.string().regex(/^c_[A-Za-z0-9]{6,32}$/);
export const VectorNodeIdSchema = z.string().regex(/^v_[A-Za-z0-9]{6,32}$/);

// ── values ────────────────────────────────────────────────────────────────────
export const HexColorSchema = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/);
export const ColorLiteralSchema = z.union([HexColorSchema, z.literal("transparent")]);
export const ColorValueSchema = z.union([ColorLiteralSchema, tokenRef("color")]);

/** Plain px number, or a constrained CSS length string. Never free-form CSS. */
export const LengthSchema = z.union([
  z.number().min(-10000).max(10000),
  z.string().regex(/^(?:-?\d{1,5}(?:\.\d{1,3})?(?:px|%|rem|em|vw|vh|svh|dvh)|auto)$/),
]);
export const SpaceValueSchema = z.union([LengthSchema, tokenRef("space")]);
export const RadiusValueSchema = z.union([
  z.number().min(0).max(10000),
  z.string().regex(/^\d{1,5}(?:\.\d{1,3})?(?:px|%|rem)$/),
  tokenRef("radius"),
]);
export const DurationValueSchema = z.union([
  z.number().int().min(0).max(10000),
  tokenRef("duration"),
]);
/** Control points of a cubic curve: x stays within 0..1, y may overshoot a little. */
export const CurveSchema = z.tuple([
  z.number().min(0).max(1),
  z.number().min(-2).max(3),
  z.number().min(0).max(1),
  z.number().min(-2).max(3),
]);
export const EasingValueSchema = z.union([
  z.enum(["linear", "ease", "ease-in", "ease-out", "ease-in-out"]),
  tokenRef("easing"),
]);

/** A colour gradient: page backgrounds and vector fills share this shape. */
export const GradientSchema = z.strictObject({
  type: z.enum(["linear", "radial"]),
  angle: z.number().min(0).max(360).optional(),
  stops: z
    .array(z.strictObject({ color: ColorValueSchema, at: z.number().min(0).max(100) }))
    .min(2)
    .max(8),
});
export type Gradient = z.infer<typeof GradientSchema>;

/**
 * Link targets. Allow-list of schemes: http(s), mailto, tel, in-page anchors and site-relative paths.
 * `javascript:`, `data:` and everything else are rejected.
 */
export const SafeHrefSchema = z
  .string()
  .max(2048)
  .regex(
    /^(?:https?:\/\/[^\s<>"']+|mailto:[^\s<>"']+|tel:[+\d\s().-]+|#[A-Za-z0-9_-]*|\/(?![/\\])[^\s<>"']*)$/,
  );

/** Name of an ink that is printed by itself, such as "CutContour" or "PANTONE 185 C". */
export const SpotNameSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9 _-]{0,31}$/);

export const IsoDateTimeSchema = z.iso.datetime();
