/**
 * Tiles or lines under headings, of which only what is seen is drawn: thousands stay quick.
 * One item is in the tab order; the arrow keys go to the others.
 */
import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { columnsFor, type GridLine, linesOf, moveBy, visible } from "./window-math.ts";

export interface Group<T> {
  id: string;
  /** Without one there is no heading. */
  label?: string;
  items: readonly T[];
  /** One below the other instead of tiles. */
  lines?: boolean;
}

export interface Sizes {
  /** Smallest width of a tile. */
  tile: number;
  /** Height over width of the picture. */
  ratio: number;
  /** Room for the words below it. */
  foot: number;
  gap: number;
  line: number;
  heading: number;
}

export interface ItemProps {
  tabIndex: 0 | -1;
  "data-cell": number;
}

/** The nearest ancestor that scrolls. */
function scroller(el: HTMLElement): HTMLElement {
  for (let at = el.parentElement; at; at = at.parentElement) {
    const { overflowY } = (at.ownerDocument.defaultView ?? window).getComputedStyle(at);
    if (overflowY === "auto" || overflowY === "scroll") return at;
  }
  return el.ownerDocument.documentElement;
}

export function WindowGrid<T>({
  groups,
  sizes,
  label,
  keyOf,
  children,
}: {
  groups: readonly Group<T>[];
  sizes: Sizes;
  label: string;
  keyOf: (item: T) => string;
  /** `cell` goes to the main button of the item. */
  children: (item: T, cell: ItemProps, index: number) => ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [range, setRange] = useState<[number, number]>([0, 1200]);
  const [active, setActive] = useState(0);
  const wanted = useRef<number | null>(null);

  const columns = columnsFor(width, sizes);
  const { lines, height, count } = useMemo(
    () => linesOf(groups, columns, width, sizes),
    [groups, columns, width, sizes],
  );
  const current = Math.min(active, Math.max(0, count - 1));

  const measure = useCallback(() => {
    const el = root.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const port = scroller(el).getBoundingClientRect();
    const view = el.ownerDocument.defaultView?.innerHeight ?? 900;
    const top = Math.max(0, port.top);
    const from = top - box.top;
    // Without layout, as in tests, a first screenful is drawn.
    const to = Math.min(view, port.bottom || view) - box.top;
    setWidth((w) => (Math.abs(w - box.width) < 1 ? w : box.width));
    // In steps, so that not every pixel of scrolling draws anew.
    const step = (n: number, up: boolean) => (up ? Math.ceil(n / 200) : Math.floor(n / 200)) * 200;
    const next: [number, number] = [step(from - 300, false), step(Math.max(to, from) + 300, true)];
    setRange((r) => (r[0] === next[0] && r[1] === next[1] ? r : next));
  }, []);

  useLayoutEffect(measure);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const port = scroller(el);
    const target = port === el.ownerDocument.documentElement ? el.ownerDocument : port;
    target.addEventListener("scroll", measure, { passive: true });
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    watch?.observe(el);
    watch?.observe(port);
    return () => {
      target.removeEventListener("scroll", measure);
      watch?.disconnect();
    };
  }, [measure]);

  // After the item an arrow key went to has been drawn.
  useEffect(() => {
    if (wanted.current === null) return;
    const cell = root.current?.querySelector<HTMLElement>(`[data-cell="${wanted.current}"]`);
    if (!cell) return;
    wanted.current = null;
    cell.focus({ preventScroll: true });
    cell.closest("[role='listitem']")?.scrollIntoView({ block: "nearest" });
  });

  const go = (index: number) => {
    const next = Math.min(count - 1, Math.max(0, index));
    const line = lines.find((l) => l.items && next >= l.first && next < l.first + l.items.length);
    const el = root.current;
    if (!line || !el) return;
    wanted.current = next;
    setActive(next);
    const port = scroller(el);
    const at = el.getBoundingClientRect().top - port.getBoundingClientRect().top + line.top;
    // Far away it is not drawn yet: go there first.
    if (at < 0) port.scrollTop += at - 8;
    else if (at + line.height > port.clientHeight)
      port.scrollTop += at + line.height - port.clientHeight + 8;
  };

  // Each group is a list of its own under its heading.
  const lists: { group: string; heading?: GridLine; rows: GridLine[] }[] = [];
  for (const line of visible(lines, range)) {
    let last = lists.at(-1);
    if (last?.group !== line.group) {
      last = { group: line.group, rows: [] };
      lists.push(last);
    }
    if (line.items) last.rows.push(line);
    else last.heading = line;
  }
  const starts = new Map<string, number>();
  for (const line of lines) if (!starts.has(line.group)) starts.set(line.group, line.first);
  const row = (line: GridLine) => (
    <div
      key={line.first}
      role="presentation"
      className={line.tiles ? "wg-tiles" : "wg-line"}
      style={
        {
          top: line.top,
          height: line.height - (line.tiles ? sizes.gap : 0),
          gap: sizes.gap,
          "--wg-columns": columns,
          "--wg-ratio": `1 / ${sizes.ratio}`,
        } as CSSProperties
      }
    >
      {(line.items as readonly T[]).map((item, i) => {
        const index = line.first + i;
        return (
          // biome-ignore lint/a11y/useSemanticElements: only a part of the list is in the page
          <div
            key={keyOf(item)}
            role="listitem"
            aria-setsize={groups.find((g) => g.id === line.group)?.items.length}
            aria-posinset={index - (starts.get(line.group) ?? 0) + 1}
            className="wg-item"
          >
            {children(item, { tabIndex: index === current ? 0 : -1, "data-cell": index }, index)}
          </div>
        );
      })}
    </div>
  );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the arrow keys go from item to item
    <div
      ref={root}
      className="wg"
      style={{ height }}
      onFocus={(e) => {
        const item = (e.target as HTMLElement).closest("[role='listitem']");
        const cell = item?.querySelector<HTMLElement>("[data-cell]")?.dataset.cell;
        if (cell) setActive(Number(cell));
      }}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (!(e.target as HTMLElement).matches("[data-cell]")) return;
        const next = moveBy(lines, current, e.key);
        if (next === null) return;
        e.preventDefault();
        e.stopPropagation();
        go(next);
      }}
    >
      {lists.map(({ group, heading, rows }) => (
        <Fragment key={group}>
          {heading ? (
            <h3 className="asset-heading wg-heading" style={{ top: heading.top }}>
              {heading.label}
              <span>{heading.total}</span>
            </h3>
          ) : null}
          {rows.length > 0 ? (
            // biome-ignore lint/a11y/useSemanticElements: see above
            <div role="list" aria-label={groups.find((g) => g.id === group)?.label ?? label}>
              {rows.map(row)}
            </div>
          ) : null}
        </Fragment>
      ))}
    </div>
  );
}
