/** How keys are written: in words on Windows and Linux, with the signs of its keyboard on a Mac. */

/** Also an iPad, whose keyboards bear the same keys. */
export const onMac = (): boolean => /Mac|iP(hone|ad|od)/.test(globalThis.navigator?.platform ?? "");

const SIGNS = [
  ["Alt", "⌥"],
  ["Shift", "⇧"],
  ["Ctrl", "⌘"],
] as const;

/** `Ctrl+Shift+G` as `⇧⌘G`. Words that are not keys stay as they are. */
export function writtenKeys(keys: string, mac = onMac()): string {
  if (!mac) return keys;
  const alone = SIGNS.find(([name]) => name === keys);
  if (alone) return alone[1];
  return keys.replace(/\b(?:(?:Ctrl|Alt|Shift)\+)+/g, (held) =>
    SIGNS.map(([name, sign]) => (held.includes(name) ? sign : "")).join(""),
  );
}
