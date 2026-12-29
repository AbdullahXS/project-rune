/** Where the lines of a WindowGrid lie. */
import type { Group, Sizes } from "./WindowGrid.tsx";

export interface GridLine {
  group: string;
  top: number;
  height: number;
  /** A heading has none. */
  items?: readonly unknown[];
  tiles?: boolean;
  /** Number of its first item in the whole list. */
  first: number;
  label?: string;
  total?: number;
}

export const columnsFor = (width: number, { tile, gap }: Pick<Sizes, "tile" | "gap">) =>
  Math.max(1, Math.floor((width + gap) / (tile + gap)));

export function linesOf<T>(
  groups: readonly Group<T>[],
  columns: number,
  width: number,
  sizes: Sizes,
): { lines: GridLine[]; height: number; count: number } {
  const lines: GridLine[] = [];
  const side = (width - sizes.gap * (columns - 1)) / columns;
  const tileHeight = Math.round(side * sizes.ratio) + sizes.foot + sizes.gap;
  let top = 0;
  let count = 0;
  for (const { id, label, items, lines: flat } of groups) {
    if (items.length === 0) continue;
    if (label !== undefined) {
      lines.push({
        group: id,
        top,
        height: sizes.heading,
        first: count,
        label,
        total: items.length,
      });
      top += sizes.heading;
    }
    const per = flat ? 1 : columns;
    const height = flat ? sizes.line : tileHeight;
    for (let i = 0; i < items.length; i += per) {
      lines.push({
        group: id,
        top,
        height,
        first: count + i,
        items: items.slice(i, i + per),
        tiles: !flat,
      });
      top += height;
    }
    count += items.length;
  }
  return { lines, height: top, count };
}

/** Those that touch the range; found by halving, as there may be thousands. */
export function visible(lines: readonly GridLine[], [from, to]: readonly [number, number]) {
  const edge = (test: (line: GridLine) => boolean) => {
    let [low, high] = [0, lines.length];
    while (low < high) {
      const mid = (low + high) >> 1;
      if (test(lines[mid] as GridLine)) high = mid;
      else low = mid + 1;
    }
    return low;
  };
  return lines.slice(
    edge((l) => l.top + l.height > from),
    edge((l) => l.top >= to),
  );
}

/** The item an arrow key leads to, or null when the key means something else. */
export function moveBy(lines: readonly GridLine[], index: number, key: string): number | null {
  const rows = lines.filter((l) => l.items);
  const last = rows.at(-1);
  if (!last) return null;
  const end = last.first + (last.items?.length ?? 0) - 1;
  if (key === "Home") return 0;
  if (key === "End") return end;
  if (key === "ArrowLeft") return Math.max(0, index - 1);
  if (key === "ArrowRight") return Math.min(end, index + 1);
  const by = { ArrowUp: -1, ArrowDown: 1, PageUp: -4, PageDown: 4 }[key];
  if (!by) return null;
  const at = rows.findIndex((l) => index >= l.first && index < l.first + (l.items?.length ?? 0));
  const row = rows[Math.min(rows.length - 1, Math.max(0, at + by))];
  const here = rows[at];
  if (!row || !here || row === here) return index;
  return row.first + Math.min(index - here.first, (row.items?.length ?? 1) - 1);
}
