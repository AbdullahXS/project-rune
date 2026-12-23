/** Which colours in a design are not in the brand palette? */

export function parsePalette(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map(normalise))].filter((c): c is string => c !== null);
}

/** `#rgb`, `#rrggbb` or `#rrggbbaa` as `#rrggbb`; anything else is null. */
export function normalise(value: string): string | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value.trim());
  const hex = match?.[1]?.toLowerCase();
  if (!hex) return null;
  if (hex.length === 3) return `#${[...hex].map((c) => c + c).join("")}`;
  return `#${hex.slice(0, 6)}`;
}

/** Every colour used anywhere in a document, with how often. */
export function coloursIn(document: unknown, found = new Map<string, number>()) {
  if (typeof document === "string") {
    const colour = normalise(document);
    if (colour) found.set(colour, (found.get(colour) ?? 0) + 1);
  } else if (document && typeof document === "object") {
    for (const value of Object.values(document)) coloursIn(value, found);
  }
  return found;
}

const channels = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

export function nearest(colour: string, palette: string[]): string | undefined {
  const [r = 0, g = 0, b = 0] = channels(colour);
  const distance = (other: string) => {
    const [x = 0, y = 0, z = 0] = channels(other);
    return (r - x) ** 2 + (g - y) ** 2 + (b - z) ** 2;
  };
  return [...palette].sort((a, c) => distance(a) - distance(c))[0];
}

export function offBrand(document: unknown, palette: string[]) {
  return [...coloursIn(document)]
    .filter(([colour]) => !palette.includes(colour))
    .sort((a, b) => b[1] - a[1])
    .map(([colour, uses]) => ({ colour, uses, suggestion: nearest(colour, palette) }));
}
