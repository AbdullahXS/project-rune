/** The colours of a picture as people name them, for the filter by colour. */
export const COLOUR_NAMES = {
  red: "#e5484d",
  orange: "#f76b15",
  yellow: "#f5d90a",
  green: "#46a758",
  teal: "#12a594",
  blue: "#0090ff",
  purple: "#8e4ec6",
  pink: "#e93d82",
  brown: "#8b5e3c",
  white: "#ffffff",
  grey: "#8d8d8d",
  black: "#000000",
} as const;
export type ColourName = keyof typeof COLOUR_NAMES;

export function nameColour(r: number, g: number, b: number): ColourName {
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  const light = (max + min) / 510;
  const chroma = max - min;
  const saturation = chroma === 0 ? 0 : chroma / (255 * (1 - Math.abs(2 * light - 1)) || 1);
  if (light < 0.1) return "black";
  if (light > 0.94) return "white";
  if (chroma < 20 || saturation < 0.13) {
    return light > 0.86 ? "white" : light < 0.16 ? "black" : "grey";
  }
  const hue =
    (max === r
      ? ((g - b) / chroma + 6) % 6
      : max === g
        ? (b - r) / chroma + 2
        : (r - g) / chroma + 4) * 60;
  if (hue < 14 || hue >= 345) return light > 0.75 ? "pink" : "red";
  if (hue < 43) return light < 0.42 || saturation < 0.45 ? "brown" : "orange";
  if (hue < 68) return light < 0.3 ? "brown" : "yellow";
  if (hue < 160) return "green";
  if (hue < 190) return "teal";
  if (hue < 252) return "blue";
  if (hue < 295) return "purple";
  return "pink";
}

/** Those that take up a fair part of it, the largest first. See-through parts count for nothing. */
export function coloursOf(rgba: Uint8ClampedArray, share = 0.12): ColourName[] {
  const counts = new Map<ColourName, number>();
  let all = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if ((rgba[i + 3] as number) < 128) continue;
    const name = nameColour(rgba[i] as number, rgba[i + 1] as number, rgba[i + 2] as number);
    counts.set(name, (counts.get(name) ?? 0) + 1);
    all++;
  }
  return [...counts]
    .filter(([, n]) => n >= all * share)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([name]) => name);
}
