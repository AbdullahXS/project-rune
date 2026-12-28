import { z } from "zod";

/** Settings of a camera's RAW file. The numbers and their limits are those of `@rune/raw`. */
const Signed = z.number().min(-100).max(100);
const Share = z.number().min(0).max(100);
const HueChangeSchema = z.strictObject({ hue: Signed, saturation: Signed, light: Signed });

export const RawSettingsSchema = z.strictObject({
  exposure: z.number().min(-5).max(5),
  /** The light of the scene. Absent: as the camera measured. */
  kelvin: z.number().min(2000).max(25000).optional(),
  tint: z.number().min(-150).max(150).optional(),
  highlights: Signed,
  shadows: Signed,
  whites: Signed,
  blacks: Signed,
  contrast: Signed,
  vibrance: Signed,
  saturation: Signed,
  curve: z
    .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
    .min(2)
    .max(16)
    .optional(),
  hues: z
    .strictObject({
      red: HueChangeSchema.optional(),
      orange: HueChangeSchema.optional(),
      yellow: HueChangeSchema.optional(),
      green: HueChangeSchema.optional(),
      aqua: HueChangeSchema.optional(),
      blue: HueChangeSchema.optional(),
      purple: HueChangeSchema.optional(),
      magenta: HueChangeSchema.optional(),
    })
    .optional(),
  sharpen: Share,
  /** Absent: worked out from the noise in the file. */
  noise: Share.optional(),
  colourNoise: Share.optional(),
  distortion: z.boolean(),
  shading: z.boolean(),
  rebuild: z.boolean(),
  look: z.enum(["camera", "flat"]),
});
export type RawSettings = z.infer<typeof RawSettingsSchema>;

/** The camera's file behind a picture, untouched; `storage` is what these settings make of it. */
export const RawSourceSchema = z.strictObject({
  key: z.string().regex(/^[a-zA-Z0-9/_.-]{1,256}$/),
  mime: z.literal("image/x-raw"),
  bytes: z
    .number()
    .int()
    .min(1)
    .max(300 * 1024 * 1024),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  /** Such as "Canon EOS 6D". */
  camera: z.string().max(120),
  settings: RawSettingsSchema,
  /** Developed at half size, which is quick, or in full. */
  size: z.enum(["half", "full"]),
});
export type RawSource = z.infer<typeof RawSourceSchema>;
