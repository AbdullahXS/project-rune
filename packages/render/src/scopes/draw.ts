import { COLUMNS, type ScopeCounts, type ScopeKind } from "./count.ts";

export type Rgb = readonly [number, number, number];
export interface ScopeColours {
  text: Rgb;
  red: Rgb;
  green: Rgb;
  blue: Rgb;
}

export interface ScopePicture {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

/**
 * Brightness of a count. A few stray pixels must be seen next to a million alike, so it grows with
 * the logarithm; what an even spread would give lies in the middle.
 */
const shade = (count: number, even: number) =>
  count ? Math.min(1, 0.18 + 0.32 * Math.log2(1 + count / even)) : 0;

/** Counts as see-through pixels, brightest value at the top. */
export function drawScope(kind: ScopeKind, n: ScopeCounts, colours: ScopeColours): ScopePicture {
  const { red, green, blue, text } = colours;
  const three = [
    [n.columns.r, n.levels.r, red],
    [n.columns.g, n.levels.g, green],
    [n.columns.b, n.levels.b, blue],
  ] as const;
  const width = kind === "parade" ? COLUMNS * 3 : COLUMNS;
  const data = new Uint8ClampedArray(width * 256 * 4);
  const put = (at: number, c: Rgb, a: number) => {
    data[at] = c[0];
    data[at + 1] = c[1];
    data[at + 2] = c[2];
    data[at + 3] = a * 255;
  };
  if (kind === "waveform" || kind === "parade") {
    const parts = kind === "waveform" ? ([[n.columns.y, n.levels.y, text]] as const) : three;
    // Each column spread over a tenth of the levels.
    const even = Math.max(1, n.pixels / COLUMNS / 26);
    parts.forEach(([counts, , colour], part) => {
      for (let i = 0; i < counts.length; i++) {
        const count = counts[i] as number;
        if (!count) continue;
        const x = part * COLUMNS + (i >> 8);
        put(((255 - (i & 255)) * width + x) * 4, colour, shade(count, even));
      }
    });
  } else if (kind === "vector") {
    const even = Math.max(1, n.pixels / 4000);
    for (let i = 0; i < n.vector.length; i++) {
      const count = n.vector[i] as number;
      if (count) put(i * 4, text, shade(count, even));
    }
  } else {
    // The tallest bar without the two ends: a black border must not flatten the rest.
    let top = 1;
    for (const [, levels] of three) {
      for (let i = 1; i < 255; i++) top = Math.max(top, levels[i] as number);
    }
    for (let x = 0; x < 256; x++) {
      const heights = three.map(([, l]) => Math.min(1, Math.sqrt((l[x] as number) / top)) * 255);
      for (let y = 0; y < 256; y++) {
        const on = three.filter((_, k) => 255 - y < (heights[k] as number) + 0.5 && heights[k]);
        if (!on.length) continue;
        const mix = [0, 1, 2].map(
          (c) => on.reduce((s, [, , colour]) => s + (colour[c] as number), 0) / on.length,
        ) as unknown as Rgb;
        put((y * 256 + x) * 4, on.length === 3 ? text : mix, on.length === 3 ? 0.45 : 0.75);
      }
    }
  }
  return { width, height: 256, data };
}
