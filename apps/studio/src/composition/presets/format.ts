import { createId, type Effect, EffectSchema, TextAnimatorSchema } from "@rune/document";
import { z } from "zod";
import { PRESET_KINDS } from "./types.ts";

/**
 * A person's own preset, and the file it travels in. A file from elsewhere is not trusted: every
 * field is listed, everything is bounded, and unknown fields refuse the whole file.
 */

export const PRESET_EXTENSION = ".runepreset";
/** Far more than any real preset needs. */
export const PRESET_FILE_LIMIT = 256 * 1024;

const time = z.number().min(0).max(600);
const handle = z.tuple([z.number().min(0).max(1), z.number().min(-10).max(10)]);
const num = z.number().min(-1e6).max(1e6);
const pair = z.tuple([num, num]);

const keys = <S extends z.ZodType>(value: S) =>
  z
    .array(
      z.strictObject({
        t: time,
        v: value,
        out: handle.optional(),
        in: handle.optional(),
        hold: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(500)
    .refine((list) => list.every((k, i) => i === 0 || k.t > (list[i - 1]?.t ?? 0)), {
      message: "Keys must be in ascending order",
    });

const anim = <S extends z.ZodType>(value: S) =>
  z.strictObject({ v: value, keys: keys(value).optional() });

/** Effects and animators are checked by the document's own schemas, with ids lent for the check. */
const effect = z.record(z.string(), z.json()).transform((raw, ctx): Omit<Effect, "id"> => {
  const parsed = EffectSchema.safeParse({ ...raw, id: createId("e") });
  if (!parsed.success || "id" in raw) {
    ctx.addIssue({ code: "custom", message: "An effect in it is not valid" });
    return z.NEVER;
  }
  const { id: _, ...rest } = parsed.data;
  return rest as Omit<Effect, "id">;
});

const animator = z.record(z.string(), z.json()).transform((raw, ctx) => {
  const parsed = TextAnimatorSchema.safeParse({ ...raw, id: createId("x") });
  if (!parsed.success || "id" in raw) {
    ctx.addIssue({ code: "custom", message: "A text animator in it is not valid" });
    return z.NEVER;
  }
  const { id: _, ...rest } = parsed.data;
  return rest;
});

const fraction = z.number().min(0).max(1);
const length = z.number().min(0).max(100000);
const turns = z.number().min(-1000).max(1000);
const seed = z.number().int().min(0).max(100000);

const shape = z.strictObject({
  trim: z
    .strictObject({ start: anim(fraction), end: anim(fraction), offset: anim(turns) })
    .optional(),
  dash: z.strictObject({ length: anim(length), gap: anim(length), offset: anim(num) }).optional(),
  wiggle: z
    .strictObject({
      size: anim(length),
      detail: anim(z.number().min(1).max(200)),
      evolution: anim(turns),
      seed,
    })
    .optional(),
  repeat: z
    .strictObject({
      copies: anim(z.number().min(0).max(500)),
      offset: anim(turns),
      position: anim(pair),
      scale: anim(pair),
      rotation: anim(num),
      fade: anim(fraction),
    })
    .optional(),
});

const track = z.discriminatedUnion("on", [
  z.strictObject({ on: z.literal("position"), keys: keys(pair) }),
  z.strictObject({ on: z.literal("scale"), keys: keys(pair) }),
  z.strictObject({ on: z.literal("rotation"), keys: keys(num) }),
  z.strictObject({ on: z.literal("opacity"), keys: keys(z.number().min(0).max(100)) }),
]);

export const OwnPresetSchema = z.strictObject({
  format: z.literal("rune.preset"),
  version: z.literal(1),
  name: z.string().trim().min(1).max(80),
  kind: z.enum(PRESET_KINDS),
  /** Seconds the motion takes; 0 when nothing in it moves. */
  duration: time,
  /** Transform changes. Positions are in pixels of a 1080 frame. */
  tracks: z.array(track).max(4).optional(),
  /** Positions in em. */
  animators: z.array(animator).max(32).optional(),
  /** Distances in pixels of a 1080 frame. */
  effects: z.array(effect).max(64).optional(),
  shape: shape.optional(),
});
export type OwnPreset = z.infer<typeof OwnPresetSchema>;

export type Parsed = { ok: true; preset: OwnPreset } | { ok: false; message: string };

export function parsePreset(text: string): Parsed {
  if (text.length > PRESET_FILE_LIMIT) return { ok: false, message: "This file is too large." };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, message: "This is not a preset file." };
  }
  try {
    const parsed = OwnPresetSchema.safeParse(raw);
    if (parsed.success) return { ok: true, preset: parsed.data };
  } catch {
    // Nesting deep enough to overflow the check is not a preset either.
  }
  return { ok: false, message: "This is not a preset this version can read." };
}
