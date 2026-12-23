/** The last colours picked, kept on this device. */
const KEY = "rune-recent-colours";
const LIMIT = 16;

export function recentColours(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list)
      ? list.filter((c): c is string => typeof c === "string" && /^#[\da-f]{6,8}$/.test(c))
      : [];
  } catch {
    return [];
  }
}

export function rememberColour(hex: string): void {
  try {
    const next = [hex, ...recentColours().filter((c) => c !== hex)].slice(0, LIMIT);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage is full or switched off; recent colours are a convenience.
  }
}
