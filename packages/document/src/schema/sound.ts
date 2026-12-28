import { z } from "zod";

/** What is done to the sound of one clip, before its volume: noise, then tone, then dynamics. */

export const EQ_KINDS = ["lowcut", "lowshelf", "bell", "highshelf", "highcut"] as const;
export type EqKind = (typeof EQ_KINDS)[number];

const EqBandSchema = z.strictObject({
  kind: z.enum(EQ_KINDS),
  /** Hz. */
  freq: z.number().min(20).max(20000),
  /** Decibels; cuts have none. */
  gain: z.number().min(-24).max(24),
  /** Width: higher is narrower. */
  q: z.number().min(0.1).max(18),
  off: z.boolean().optional(),
});
export type EqBand = z.infer<typeof EqBandSchema>;

export const SoundFxSchema = z.strictObject({
  noise: z
    .strictObject({
      off: z.boolean().optional(),
      /** Most decibels the steady noise is lowered by. */
      amount: z.number().min(0).max(40),
    })
    .optional(),
  eq: z
    .strictObject({ off: z.boolean().optional(), bands: z.array(EqBandSchema).max(8) })
    .optional(),
  comp: z
    .strictObject({
      off: z.boolean().optional(),
      /** Decibels below full scale. */
      threshold: z.number().min(-60).max(0),
      ratio: z.number().min(1).max(20),
      /** Milliseconds. */
      attack: z.number().min(0.1).max(200),
      release: z.number().min(5).max(3000),
      /** Decibels over which it sets in. */
      knee: z.number().min(0).max(24),
      /** Decibels added afterwards; left out: as much as the settings take from loud sound. */
      makeup: z.number().min(-24).max(24).optional(),
    })
    .optional(),
});
export type SoundFx = z.infer<typeof SoundFxSchema>;

/** Right for a voice on an ordinary microphone, and gentle on everything else. */
export const SOUND_FX_DEFAULTS: { [K in keyof SoundFx]-?: NonNullable<SoundFx[K]> } = {
  noise: { amount: 18 },
  eq: {
    bands: [
      { kind: "lowcut", freq: 80, gain: 0, q: 0.707 },
      { kind: "lowshelf", freq: 200, gain: 0, q: 0.707 },
      { kind: "bell", freq: 1000, gain: 0, q: 1 },
      { kind: "highshelf", freq: 6000, gain: 0, q: 0.707 },
    ],
  },
  comp: { threshold: -24, ratio: 3, attack: 8, release: 150, knee: 8 },
};
