/** Neighbouring frames shown faintly under the current one, earlier ones warm, later ones cool. */
import { blank, type Pixels } from "./pixels.ts";

const EARLIER = [235, 64, 52] as const;
const LATER = [46, 110, 235] as const;

/**
 * `before` and `after`: nearest first. The further away, the fainter. `strength` from 0 to 1;
 * `tint`: how far the colours move to red or blue.
 */
export function onion(
  current: Pixels,
  before: readonly Pixels[],
  after: readonly Pixels[],
  strength = 0.45,
  tint = 0.6,
): Pixels {
  const out = blank(current.width, current.height);
  // Kept premultiplied while layers are laid on each other.
  const mix = new Float32Array(out.data.length);
  const lay = (p: Pixels, alpha: number, to?: readonly [number, number, number]) => {
    const [w, h] = [Math.min(p.width, out.width), Math.min(p.height, out.height)];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * p.width + x) * 4;
        const a = ((p.data[i + 3] as number) / 255) * alpha;
        if (a === 0) continue;
        const o = (y * out.width + x) * 4;
        for (let c = 0; c < 3; c++) {
          const own = p.data[i + c] as number;
          const v = to ? own + ((to[c] as number) - own) * tint : own;
          mix[o + c] = v * a + (mix[o + c] as number) * (1 - a);
        }
        mix[o + 3] = a + (mix[o + 3] as number) * (1 - a);
      }
    }
  };
  const skins = [
    ...before.map((p, i) => ({ p, i, to: EARLIER, of: before.length })),
    ...after.map((p, i) => ({ p, i, to: LATER, of: after.length })),
  ].sort((a, b) => b.i - a.i);
  for (const { p, i, to, of } of skins) lay(p, strength * (1 - i / of), to);
  lay(current, 1);
  for (let i = 0; i < mix.length; i += 4) {
    const a = mix[i + 3] as number;
    if (a === 0) continue;
    for (let c = 0; c < 3; c++) out.data[i + c] = (mix[i + c] as number) / a;
    out.data[i + 3] = a * 255;
  }
  return out;
}
