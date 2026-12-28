import { z } from "zod";
import {
  DurationTokenSchema,
  EasingTokenSchema,
  RadiusTokenSchema,
  ShadowTokenSchema,
  SpaceTokenSchema,
  TextTokenSchema,
} from "./dna.ts";
import { HexColorSchema, TokenKeySchema } from "./primitives.ts";

export const ModeGroupIdSchema = z.string().regex(/^g_[A-Za-z0-9]{6,32}$/);
export const ModeIdSchema = z.string().regex(/^i_[A-Za-z0-9]{6,32}$/);

/** The value a token takes in a mode. A font names another font of the project. */
export const MODE_VALUE_SCHEMAS = {
  color: HexColorSchema,
  space: SpaceTokenSchema,
  radius: RadiusTokenSchema,
  shadow: ShadowTokenSchema,
  font: TokenKeySchema,
  text: TextTokenSchema,
  duration: DurationTokenSchema,
  easing: EasingTokenSchema,
} as const;

const values = <T extends z.ZodType>(value: T) => z.record(TokenKeySchema, value).optional();

export const ModeValuesSchema = z.strictObject({
  color: values(MODE_VALUE_SCHEMAS.color),
  space: values(MODE_VALUE_SCHEMAS.space),
  radius: values(MODE_VALUE_SCHEMAS.radius),
  shadow: values(MODE_VALUE_SCHEMAS.shadow),
  font: values(MODE_VALUE_SCHEMAS.font),
  text: values(MODE_VALUE_SCHEMAS.text),
  duration: values(MODE_VALUE_SCHEMAS.duration),
  easing: values(MODE_VALUE_SCHEMAS.easing),
});
export type ModeValues = z.infer<typeof ModeValuesSchema>;

export const ModeSchema = z.strictObject({
  id: ModeIdSchema,
  name: z.string().min(1).max(60),
  /** Only what differs from the design system. Always empty for the first mode. */
  values: ModeValuesSchema,
});
export type Mode = z.infer<typeof ModeSchema>;

/**
 * One way in which tokens vary, such as theme, brand or density. The first mode is the design
 * system as it stands. A token varies in one group only, so groups can be combined freely.
 */
export const ModeGroupSchema = z.strictObject({
  id: ModeGroupIdSchema,
  name: z.string().min(1).max(60),
  modes: z.array(ModeSchema).min(1).max(20),
  /** On published pages, the mode for visitors whose device is set to dark. */
  whenDark: ModeIdSchema.optional(),
});
export type ModeGroup = z.infer<typeof ModeGroupSchema>;

/** The modes chosen for an element and everything in it, by group. */
export const ModeChoiceSchema = z.record(ModeGroupIdSchema, ModeIdSchema);
export type ModeChoice = z.infer<typeof ModeChoiceSchema>;
