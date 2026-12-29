/** Page numbers as people write them. */

/** `1-3, 7` as page numbers; null when it is not understood. */
export function readRange(text: string, count: number): number[] | null {
  const out = new Set<number>();
  for (const piece of text.split(",").map((p) => p.trim())) {
    if (!piece) continue;
    const match = /^(\d{1,5})(?:\s*[-–]\s*(\d{1,5}))?$/.exec(piece);
    if (!match) return null;
    const from = Number(match[1]);
    const to = Number(match[2] ?? match[1]);
    if (from < 1 || to > count || from > to) return null;
    for (let n = from; n <= to; n++) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}
export function writeRange(pages: readonly number[]): string {
  const out: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    const from = pages[i] as number;
    let to = from;
    while (pages[i + 1] === to + 1) to = pages[++i] as number;
    out.push(from === to ? String(from) : `${from}-${to}`);
  }
  return out.join(", ");
}
