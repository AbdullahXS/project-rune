/** How colours come out of a press, as far as a screen can show it. */
import { type ToCmyk, toLab, withInkLimit } from "./colour.ts";
import type { IccProfile } from "./icc.ts";

/** Distances below this can hardly be told apart side by side. */
export const SEEN = 3;

export interface Printed {
  /** 0 to 255. */
  rgb: [number, number, number];
  /** How far it is from what was asked for, in steps of Lab. */
  away: number;
}

const D50 = [0.9642, 1, 0.8249] as const;
const straight = (f: number) => (f > 6 / 29 ? f ** 3 : ((f - 4 / 29) * 3132) / 24389);
const code = (v: number) => {
  const x = Math.max(0, Math.min(1, v));
  return 255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055);
};

/** Lab on a white as a colour of the screen; what a screen cannot show is cut off. */
function toRgb(
  [L, a, b]: readonly [number, number, number],
  white: readonly number[],
): Printed["rgb"] {
  const y = (L + 16) / 116;
  const [X, Y, Z] = [y + a / 500, y, y - b / 200].map((f, i) => straight(f) * white[i]!) as [
    number,
    number,
    number,
  ];
  return [
    code(3.1338561 * X - 1.6168667 * Y - 0.4906146 * Z),
    code(-0.9787684 * X + 1.9161415 * Y + 0.033454 * Z),
    code(0.0719453 * X - 0.2289914 * Y + 1.4052427 * Z),
  ];
}

/**
 * What a colour (0 to 255) becomes in print with a profile. `asPaper` shows the tone of the paper
 * too; without it paper is the white of the screen. Null when the profile cannot say.
 */
export function printedWith(
  profile: IccProfile,
  options: { limit: number; asPaper: boolean },
): ((r: number, g: number, b: number) => Printed) | null {
  const { look } = profile;
  if (!look) return null;
  const convert: ToCmyk = withInkLimit(profile.convert, options.limit);
  const inks = new Float64Array(4);
  convert(0, 0, 0, inks);
  // No print is as black as a screen: that alone is not a colour that is lost.
  const darkest = look(inks)[0];
  const white = options.asPaper ? profile.paper : D50;
  return (r, g, b) => {
    const [L, a, bb] = toLab(r, g, b);
    convert(r, g, b, inks);
    const seen = look(inks);
    return {
      rgb: toRgb(seen, white),
      away: Math.hypot(seen[0] - Math.max(L, darkest), seen[1] - a, seen[2] - bb),
    };
  };
}
