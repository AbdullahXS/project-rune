/**
 * A look-ahead peak limiter. Sound that stays within full scale passes through bit for bit; a
 * peak above it turns the volume down just before it arrives and lets it back slowly.
 */
import type { Stereo } from "./mix.ts";

/** Seconds the limiter looks ahead. */
export const LOOKAHEAD = 0.005;
const RELEASE = 0.15;

export class Limiter {
  /** How many samples past the ones wanted `process` must be given. */
  readonly ahead: number;
  private readonly release: number;
  private held = 1;
  private readonly ring: Float64Array;
  private at = 0;
  /** Ring entries below 1, so that silence in the gain costs nothing and stays exactly 1. */
  private lowered = 0;

  constructor(rate: number) {
    this.ahead = Math.round(LOOKAHEAD * rate);
    this.release = 1 - Math.exp(-1 / (RELEASE * rate));
    this.ring = new Float64Array(this.ahead).fill(1);
  }

  /**
   * Limits the first `frames` samples of `input` in place. What follows them is only looked at,
   * and is given again, unchanged, as the start of the next piece.
   */
  process(input: Stereo, frames: number): Stereo {
    const [left, right] = input;
    const length = left.length;
    const need = new Float64Array(length);
    let loud = false;
    for (let i = 0; i < length; i++) {
      const peak = Math.max(Math.abs(left[i] as number), Math.abs(right[i] as number));
      need[i] = peak > 1 ? 1 / peak : 1;
      loud ||= peak > 1;
    }
    const out: Stereo = [left.subarray(0, frames), right.subarray(0, frames)];
    if (!loud && this.held === 1 && this.lowered === 0) return out;
    // Smallest gain needed in [i, i + ahead]: a queue of rising values.
    const queue = new Int32Array(length);
    let head = 0;
    let tail = 0;
    let next = 0;
    for (let i = 0; i < frames; i++) {
      for (; next < Math.min(length, i + this.ahead + 1); next++) {
        const value = need[next] as number;
        while (tail > head && (need[queue[tail - 1] as number] as number) >= value) tail--;
        queue[tail++] = next;
      }
      while ((queue[head] as number) < i) head++;
      const floor = need[queue[head] as number] as number;
      let held = this.held + (1 - this.held) * this.release;
      if (held > 0.99999) held = 1;
      this.held = Math.min(floor, held);
      // Averaged over the look-ahead, so the volume turns down smoothly and in time.
      if ((this.ring[this.at] as number) < 1) this.lowered--;
      if (this.held < 1) this.lowered++;
      this.ring[this.at] = this.held;
      this.at = (this.at + 1) % this.ring.length;
      if (this.lowered === 0) continue;
      let sum = 0;
      for (let k = 0; k < this.ring.length; k++) sum += this.ring[k] as number;
      const gain = sum / this.ring.length;
      out[0][i] = Math.min(1, Math.max(-1, (left[i] as number) * gain));
      out[1][i] = Math.min(1, Math.max(-1, (right[i] as number) * gain));
    }
    return out;
  }
}
