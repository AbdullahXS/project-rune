import type { RuneNode } from "@rune/document";

/** A hex colour apart from its opacity (0 to 100). Anything else gives nothing. */
export function splitAlpha(value: unknown): { base: string; opacity: number } | undefined {
  if (typeof value !== "string" || !/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value))
    return;
  const short = value.length < 7;
  const digits = [...value.slice(1).toLowerCase()].flatMap((d) => (short ? [d, d] : [d])).join("");
  const alpha = digits.length === 8 ? Number.parseInt(digits.slice(6), 16) : 255;
  return { base: `#${digits.slice(0, 6)}`, opacity: Math.round((alpha / 255) * 100) };
}

export function withAlpha(base: string, opacity: number): string {
  if (opacity >= 100) return base;
  const alpha = Math.round((Math.max(0, opacity) / 100) * 255);
  return `${base}${alpha.toString(16).padStart(2, "0")}`;
}

// Nodes are replaced, never changed, so what one uses is worked out once.
const used = new WeakMap<RuneNode, string[]>();

function collect(value: unknown, into: string[]): void {
  const colour = splitAlpha(value);
  if (colour) into.push(withAlpha(colour.base, colour.opacity));
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) if (k !== "boxShadow") collect(v, into);
}

/** The design's own colours that are not in its design system, most used first. */
export function designColours(nodes: Record<string, RuneNode>, known: string[], limit = 7) {
  const counts = new Map<string, number>();
  for (const node of Object.values(nodes)) {
    let colours = used.get(node);
    if (!colours) {
      colours = [];
      collect(node.style, colours);
      used.set(node, colours);
    }
    for (const c of colours) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  for (const k of known) {
    const c = splitAlpha(k);
    if (c) counts.delete(withAlpha(c.base, c.opacity));
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([c]) => c);
}
