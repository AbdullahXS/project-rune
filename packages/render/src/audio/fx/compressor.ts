/**
 * The compressor: level in decibels, a soft knee, then a detector that follows peaks with separate,
 * smoothly joined attack and release (Giannoulis, Massberg and Reiss, "Digital dynamic range
 * compressor design", 2012). Both channels are turned down alike, so the image does not wander.
 */
import type { SoundFx } from "@rune/document";
import type { Stereo } from "../mix.ts";

type Settings = NonNullable<SoundFx["comp"]>;

/** Decibels out for decibels in, without makeup. */
export function curve({ threshold, ratio, knee }: Settings, level: number): number {
  const over = level - threshold;
  if (2 * over <= -knee) return level;
  if (2 * over < knee) return level + ((1 / ratio - 1) * (over + knee / 2) ** 2) / (2 * knee);
  return threshold + over / ratio;
}

/** Half of what a full-scale peak loses: about as loud as before, without going over. */
export const makeupOf = (s: Settings) => s.makeup ?? Math.round(-curve(s, 0) * 5) / 10;

export class Compressor {
  private readonly settings: Settings;
  private readonly attack: number;
  private readonly release: number;
  private readonly makeup: number;
  private held = 0;
  private smooth = 0;
  /** Most decibels taken in the last piece, for a meter. */
  reduction = 0;

  constructor(settings: Settings, rate: number) {
    this.settings = settings;
    this.attack = Math.exp(-1000 / (settings.attack * rate));
    this.release = Math.exp(-1000 / (settings.release * rate));
    this.makeup = makeupOf(settings);
  }

  process([left, right]: Stereo): void {
    const { attack, release, makeup, settings } = this;
    let { held, smooth } = this;
    this.reduction = 0;
    for (let i = 0; i < left.length; i++) {
      const peak = Math.max(Math.abs(left[i] as number), Math.abs(right[i] as number));
      const level = 20 * Math.log10(Math.max(1e-6, peak));
      const wanted = level - curve(settings, level);
      held = Math.max(wanted, release * held + (1 - release) * wanted);
      smooth = attack * smooth + (1 - attack) * held;
      if (smooth > this.reduction) this.reduction = smooth;
      const gain = 10 ** ((makeup - smooth) / 20);
      left[i] = (left[i] as number) * gain;
      right[i] = (right[i] as number) * gain;
    }
    this.held = held;
    this.smooth = smooth;
  }
}
