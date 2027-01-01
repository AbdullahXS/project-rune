/**
 * How tall text and tables become. The Studio measures with the browser that also draws them;
 * without one (tests, workers) sizes are estimated.
 */
import {
  isTokenRef,
  parseTokenPath,
  type RuneDocument,
  type RuneNode,
  type StyleProps,
} from "@rune/document";

export interface Advances {
  /** Distance of each offset from the start, with the text set on one endless line. */
  x: number[];
  hyphen: number;
  /** Of the element's own font, in pixels. */
  ascent: number;
  descent: number;
}

export interface Measurer {
  /** Offsets rise. Only the element's own text is measured, without its box. */
  /**
   * With `anyDirection` the widths of words are added up, so that they are right for text that runs
   * from right to left as well.
   */
  advances(
    doc: RuneDocument,
    node: RuneNode,
    offsets: readonly number[],
    anyDirection: boolean,
  ): Advances | null;
  /** Heights of the rows of a composed table in `width` pixels. */
  rows(doc: RuneDocument, tableId: string, width: number): number[] | null;
}

let measurer: Measurer | null = null;
let version = 0;
const listeners = new Set<() => void>();

export function setMeasurer(next: Measurer | null): void {
  measurer = next;
  measuresChanged();
}
/** Call when the same words may now measure differently, such as after a font has loaded. */
export function measuresChanged(): void {
  version++;
  for (const listener of [...listeners]) listener();
}
export const measureVersion = (): number => version;
export function onMeasuresChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const tokenKey = (value: unknown) =>
  isTokenRef(value) ? (parseTokenPath(value.token)?.key ?? "") : "";

export function px(doc: RuneDocument, value: unknown): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const match = /^(-?[\d.]+)px$/.exec(value);
    return match ? Number(match[1]) : null;
  }
  return isTokenRef(value) ? (doc.dna.space[tokenKey(value)] ?? null) : null;
}

/** Size and line height in pixels, from the element's own style and its text style. */
export function typeSize(doc: RuneDocument, node: RuneNode): { size: number; line: number } {
  const s = node.style.base;
  const token = s.textStyle ? doc.dna.text[tokenKey(s.textStyle)] : undefined;
  const size = s.fontSize ?? token?.size ?? (node.type === "heading" ? 32 : 16);
  return { size, line: size * (s.lineHeight ?? token?.lineHeight ?? 1.2) };
}

export interface Inner {
  /** Room for the words, or null where the box has no size in pixels. */
  width: number | null;
  height: number | null;
  top: number;
  left: number;
  bottom: number;
}
/** Borders and padding of a box, in pixels as far as they are known. */
export function edgesOf(doc: RuneDocument, s: StyleProps) {
  type Side = "Top" | "Right" | "Bottom" | "Left";
  const border = (side: Side) =>
    (s[`border${side}Style`] ?? s.borderStyle ?? "none") === "none"
      ? 0
      : (s[`border${side}Width`] ?? s.borderWidth ?? 0);
  const padding = (side: Side) => px(doc, s[`padding${side}`]) ?? 0;
  const all = (of: (side: Side) => number) => ({
    top: of("Top"),
    right: of("Right"),
    bottom: of("Bottom"),
    left: of("Left"),
  });
  return { border: all(border), padding: all(padding) };
}
export function innerBox(doc: RuneDocument, node: RuneNode): Inner {
  const s = node.style.base;
  const { border, padding } = edgesOf(doc, s);
  const top = border.top + padding.top;
  const right = border.right + padding.right;
  const bottom = border.bottom + padding.bottom;
  const left = border.left + padding.left;
  const width = px(doc, s.width);
  const height = px(doc, s.height);
  return {
    width: width === null ? null : Math.max(1, width - left - right),
    height: height === null ? null : Math.max(0, height - top - bottom),
    top,
    left,
    bottom,
  };
}

/** Every letter about half as wide as it is high. */
function estimate(doc: RuneDocument, node: RuneNode, offsets: readonly number[]): Advances {
  const { size } = typeSize(doc, node);
  return {
    x: offsets.map((o) => o * size * 0.5),
    hyphen: size * 0.5,
    ascent: size * 0.9,
    descent: size * 0.2,
  };
}
export const advancesOf = (
  doc: RuneDocument,
  node: RuneNode,
  offsets: readonly number[],
  anyDirection = false,
): Advances => measurer?.advances(doc, node, offsets, anyDirection) ?? estimate(doc, node, offsets);

/** Baseline of an element's first line, from the top of its text. */
export function firstBaseline(doc: RuneDocument, node: RuneNode): number {
  const { line } = typeSize(doc, node);
  const { ascent, descent } = advancesOf(doc, node, [0]);
  return line / 2 + (ascent - descent) / 2;
}

export function measureRows(doc: RuneDocument, tableId: string, width: number): number[] {
  const measured = measurer?.rows(doc, tableId, width);
  if (measured) return measured;
  const rows = (doc.nodes[tableId]?.children ?? []).flatMap((part) =>
    (doc.nodes[part]?.children ?? []).filter((id) => doc.nodes[id]?.id && isRow(doc, id)),
  );
  return rows.map((id) => {
    const row = doc.nodes[id]!;
    const cells = row.children.map((cell) => {
      const node = doc.nodes[cell]!;
      const box = innerBox(doc, node);
      const each = width / Math.max(1, row.children.length) - box.left * 2;
      const { size, line } = typeSize(doc, node);
      const text = node.type === "text" ? node.props.text : "";
      const lines = text
        .split("\n")
        .reduce((sum, l) => sum + Math.max(1, Math.ceil((l.length * size * 0.5) / each)), 0);
      return lines * line + box.top + box.bottom;
    });
    return Math.max(px(doc, row.style.base.height) ?? 0, ...cells);
  });
}
const isRow = (doc: RuneDocument, id: string) =>
  (doc.nodes[id] as { made?: { tag?: string } } | undefined)?.made?.tag === "tr";
