/**
 * Khronos PBR Neutral, forwards and back. Below the shoulder it only removes the shine that even
 * light adds to a surface. Khronos takes 4 % for that, a polished surface seen head on; a matte one
 * adds about 1.2 %, and with that a matte brand colour comes out as itself.
 */
const SHINE = 0.012;
const START = 0.8 - 0.04;
const DESATURATE = 0.15;
type Rgb = [number, number, number];

export function neutral(color: Rgb): Rgb {
  const low = Math.min(...color);
  const offset = low < 2 * SHINE ? low - (low * low) / (4 * SHINE) : SHINE;
  const c = color.map((v) => v - offset) as Rgb;
  const peak = Math.max(...c);
  if (peak < START) return c;
  const d = 1 - START;
  const next = 1 - (d * d) / (peak + d - START);
  const g = 1 - 1 / (DESATURATE * (peak - next) + 1);
  return c.map((v) => v * (next / peak) * (1 - g) + next * g) as Rgb;
}

/** The light that `neutral` shows as `color`. Full white would need endless light, so it stops short. */
export function inverseNeutral(color: Rgb, ceiling = 0.985): Rgb {
  let c = color.map((v) => Math.min(v, ceiling)) as Rgb;
  const next = Math.max(...c);
  if (next >= START) {
    const d = 1 - START;
    const peak = (d * d) / (1 - next) - d + START;
    const g = 1 - 1 / (DESATURATE * (peak - next) + 1);
    c = c.map((v) => ((v - next * g) / (1 - g)) * (peak / next)) as Rgb;
  }
  const low = Math.min(...c);
  const before = low < SHINE ? Math.sqrt(Math.max(low, 0) * 4 * SHINE) : low + SHINE;
  return c.map((v) => v + before - low) as Rgb;
}

/**
 * Light that keeps the hue of `color`. No light shows a colour that is both strong and as bright as
 * the display can be; such a one comes out as much darker as it takes.
 */
export function lightOf(color: Rgb): Rgb {
  const possible = (k: number) => {
    const wanted = color.map((v) => v * k) as Rgb;
    const shown = neutral(inverseNeutral(wanted, 1));
    return shown.every((v, i) => Math.abs(v - (wanted[i] as number)) < 0.003);
  };
  let least = 0;
  let most = 1;
  if (possible(1)) least = 1;
  for (let i = 0; i < 12 && least < most; i++) {
    const middle = (least + most) / 2;
    if (possible(middle)) least = middle;
    else most = middle;
  }
  return inverseNeutral(color.map((v) => v * least) as Rgb);
}

export const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
