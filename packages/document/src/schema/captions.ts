import { z } from "zod";
import { ColorValueSchema, tokenRef } from "./primitives.ts";

/**
 * One subtitle. The plain form that files, the editor and speech recognition hand to each other:
 * seconds, counted from the start of the subtitle layer, and text whose line breaks are kept.
 */
export const CaptionCueSchema = z
  .strictObject({
    start: z.number().min(0).max(360000),
    end: z.number().min(0).max(360000),
    text: z.string().max(2000),
  })
  .refine((c) => c.end > c.start, { message: "A subtitle must end after it starts" });
export type CaptionCue = z.infer<typeof CaptionCueSchema>;

export const MAX_CUES = 20000;

/** 0,0 is the middle of the last line's baseline: more lines grow upwards. */
export const CaptionsPropsSchema = z.strictObject({
  cues: z
    .array(CaptionCueSchema)
    .max(MAX_CUES)
    .refine((cues) => cues.every((c, i) => i === 0 || c.start >= (cues[i - 1]?.start ?? 0)), {
      message: "Subtitles must be in order of time",
    }),
  /** Time inside the subtitles when the layer starts; 0 unless its beginning was cut off. */
  offset: z.number().min(0).max(360000),
  /** Drawn into the picture. Off: only written to a file of their own. */
  burn: z.boolean(),
  /** Such as "en" or "pt-BR", for the file. */
  language: z
    .string()
    .regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/)
    .optional(),
  font: tokenRef("font"),
  weight: z.number().int().min(100).max(900),
  italic: z.boolean().optional(),
  size: z.number().min(1).max(2000),
  /** Line height as a multiple of the size. */
  leading: z.number().min(0.5).max(4),
  align: z.enum(["left", "center", "right"]),
  /** Lines are broken at this width. */
  width: z.number().min(1).max(100000),
  fill: ColorValueSchema,
  outline: z
    .strictObject({ color: ColorValueSchema, width: z.number().min(0).max(200) })
    .optional(),
  /** A plate behind every line. */
  plate: z
    .strictObject({
      color: ColorValueSchema,
      padding: z.number().min(0).max(1000),
      radius: z.number().min(0).max(1000),
    })
    .optional(),
});
export type CaptionsProps = z.infer<typeof CaptionsPropsSchema>;
