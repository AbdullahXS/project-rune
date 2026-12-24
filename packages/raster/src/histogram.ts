/** How often each of the 256 values occurs, per channel and for brightness. */
import { luma } from "./adjust.ts";

export interface Histogram {
  red: Uint32Array;
  green: Uint32Array;
  blue: Uint32Array;
  luma: Uint32Array;
  /** Pixels counted. Clear ones are left out. */
  count: number;
}

export function histogram(px: Uint8ClampedArray): Histogram {
  const out = {
    red: new Uint32Array(256),
    green: new Uint32Array(256),
    blue: new Uint32Array(256),
    luma: new Uint32Array(256),
    count: 0,
  };
  const add = (to: Uint32Array, v: number) => {
    to[v] = (to[v] as number) + 1;
  };
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue;
    const [r, g, b] = [px[i] as number, px[i + 1] as number, px[i + 2] as number];
    add(out.red, r);
    add(out.green, g);
    add(out.blue, b);
    add(out.luma, Math.round(luma(r, g, b)));
    out.count++;
  }
  return out;
}
