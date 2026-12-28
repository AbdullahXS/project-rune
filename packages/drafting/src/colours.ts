/** The 255 numbered colours of DXF files, made by the rule they follow instead of a table. */
const FIRST = [
  "#000000",
  "#ff0000",
  "#ffff00",
  "#00ff00",
  "#00ffff",
  "#0000ff",
  "#ff00ff",
  "#000000",
  "#414141",
  "#808080",
];
const GREYS = [51, 91, 132, 173, 214, 255];

export function numberedColour(n: number): string {
  if (n < 10) return FIRST[Math.max(0, n)] as string;
  const hex = (rgb: number[]) =>
    `#${rgb.map((v) => Math.floor(v).toString(16).padStart(2, "0")).join("")}`;
  if (n >= 250) return hex(Array(3).fill(GREYS[Math.min(5, n - 250)] as number));
  const hue = (Math.floor(n / 10) - 1) * 15;
  const top = [255, 165, 127, 76, 38][Math.floor((n % 10) / 2)] ?? 255;
  const share = (at: number) => {
    const h = (((hue + at) % 360) + 360) % 360;
    return h < 60 ? h / 60 : h < 180 ? 1 : h < 240 ? (240 - h) / 60 : 0;
  };
  // Even numbers are full colours, odd ones are mixed with half of white.
  return hex(
    [120, 0, 240].map((at) => {
      const v = share(at);
      return top * (n % 2 ? 0.5 + v / 2 : v);
    }),
  );
}
const channels = (hex: string): [number, number, number] => {
  const h = hex.length <= 5 ? [...hex.slice(1, 4)].map((c) => c + c).join("") : hex.slice(1, 7);
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};
export const rgbOf = channels;
export function nearestNumber(hex: string): number {
  const [r, g, b] = channels(hex);
  // Black and white are one number: drawn dark on paper, light on a black screen.
  if (Math.max(r, g, b) < 48) return 7;
  let best = 7;
  let least = Infinity;
  for (let n = 1; n < 256; n++) {
    if (n === 7) continue;
    const [x, y, z] = channels(numberedColour(n));
    const d = 2 * (r - x) ** 2 + 4 * (g - y) ** 2 + 3 * (b - z) ** 2;
    if (d < least) {
      least = d;
      best = n;
    }
  }
  return best;
}
