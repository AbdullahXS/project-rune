/** Formatted text and type settings as SVG attributes, matching what the canvas shows. */
import {
  normalizeRuns,
  type StyleProps,
  type TextFormat,
  type TextRun,
  textLines,
} from "@rune/document";
import { type ElementNode, element, formatNumber as n } from "@rune/graphics";
import type { TextLine } from "./export-svg.ts";
import { axisSettings } from "./font-axes.ts";
import { featureSettings, SCRIPT_SCALE } from "./text.ts";

export interface TextValues {
  color(value: unknown): string | null;
  /** A `font-family` list, or null. */
  font(value: unknown): string | null;
  paint(name: string, value: string): Record<string, string>;
}

/** What the whole element adds to its `<text>`. */
export function textAttrs(s: StyleProps, size: number, v: TextValues): Record<string, string> {
  const out: Record<string, string> = {};
  if (s.fontStyle === "italic") out["font-style"] = "italic";
  const css: string[] = [];
  if (s.fontCaps && s.fontCaps !== "normal") css.push(`font-variant-caps:${s.fontCaps}`);
  const features = featureSettings(s.fontFeatures);
  if (features) css.push(`font-feature-settings:${features}`);
  const axes = axisSettings(s.fontAxes);
  if (axes) css.push(`font-variation-settings:${axes}`);
  if (s.textDecoration && s.textDecoration !== "none") {
    out["text-decoration"] = s.textDecoration;
    if (s.decorationStyle) css.push(`text-decoration-style:${s.decorationStyle}`);
    if (s.decorationThickness !== undefined) {
      css.push(`text-decoration-thickness:${n(s.decorationThickness * size)}px`);
    }
    if (s.decorationOffset !== undefined) {
      css.push(`text-underline-offset:${n(s.decorationOffset * size)}px`);
    }
    const line = v.color(s.decorationColor);
    if (line) css.push(`text-decoration-color:${line}`);
  }
  const edge = s.textStroke && s.textStroke.width > 0 ? v.color(s.textStroke.color) : null;
  if (s.textStroke && edge) {
    Object.assign(out, v.paint("stroke", edge), { "stroke-width": n(s.textStroke.width) });
  }
  if (css.length > 0) out.style = css.join(";");
  return out;
}

function runAttrs(f: TextFormat, size: number, v: TextValues): Record<string, string> {
  const ink = v.color(f.color);
  const lines = [...(f.underline ? ["underline"] : []), ...(f.strike ? ["line-through"] : [])];
  const scale = (f.scale ?? 1) * (f.script ? SCRIPT_SCALE : 1);
  const family = v.font(f.font);
  return {
    ...(ink && v.paint("fill", ink)),
    ...(f.weight && { "font-weight": String(f.weight) }),
    ...(f.italic !== undefined && { "font-style": f.italic ? "italic" : "normal" }),
    ...(lines.length > 0 && { "text-decoration": lines.join(" ") }),
    ...(scale !== 1 && { "font-size": n(size * scale) }),
    ...(family && { "font-family": family }),
  };
}

export interface RichText {
  text: string;
  runs: readonly TextRun[] | undefined;
  list: "bullet" | "number" | undefined;
}

/** Where a piece begins: a right-to-left one at its right end, as SVG counts "start". */
export const startOf = (line: Pick<TextLine, "x" | "rtl" | "width">): number =>
  line.rtl ? line.x + (line.width ?? 0) : line.x;

/** A right-to-left piece says that it is one. */
export const directionAttrs = (line: Pick<TextLine, "rtl">): Record<string, string> =>
  line.rtl ? { direction: "rtl", "unicode-bidi": "embed" } : {};

/** How wide the browser set a piece and its paragraph, for a program that draws from the SVG. */
export const pieceAttrs = (
  line: Pick<TextLine, "width" | "block">,
  marked: boolean | undefined,
): Record<string, string> =>
  marked
    ? {
        ...(line.width !== undefined && { "data-w": n(line.width) }),
        ...(line.block !== undefined && { "data-b": String(line.block) }),
      }
    : {};

/** Pieces the canvas measured, each at its own place. Highlights are boxes behind the words. */
export function measuredPieces(
  rich: RichText,
  lines: readonly TextLine[],
  yOf: (line: TextLine) => number,
  size: number,
  v: TextValues,
  cased: (text: string) => string,
  marked?: boolean,
): { marks: ElementNode[]; spans: ElementNode[] } {
  const runs = normalizeRuns(rich.text, rich.runs);
  const marks: ElementNode[] = [];
  const spans = lines.map((line) => {
    const run = line.run === undefined ? undefined : runs[line.run];
    const mark = run && v.color(run.highlight);
    if (mark && line.box) {
      marks.push(
        element("rect", {
          x: n(line.box.x),
          y: n(line.box.y),
          width: n(line.box.width),
          height: n(line.box.height),
          ...v.paint("fill", mark),
        }),
      );
    }
    const span = element(
      "tspan",
      {
        x: n(startOf(line)),
        y: n(yOf(line)),
        ...directionAttrs(line),
        ...pieceAttrs(line, marked),
        ...(run && runAttrs(run, size, v)),
      },
      [cased(line.text)],
    );
    return run?.href ? element("a", { href: run.href }, [span]) : span;
  });
  return { marks, spans };
}

/** Without measurements the pieces of a line simply follow each other. */
export function flowingPieces(
  rich: RichText,
  at: (line: number) => { x: number; y: number },
  size: number,
  v: TextValues,
  cased: (text: string) => string,
): ElementNode[] {
  return textLines(rich.text, rich.runs).map((line, i) => {
    const { x, y } = at(i);
    const marker = rich.list ? (rich.list === "number" ? `${i + 1}. ` : "• ") : "";
    return element("tspan", { x: n(x), y: n(y) }, [
      ...(marker ? [marker] : []),
      ...line.map((s) =>
        s.format
          ? element(
              "tspan",
              {
                ...runAttrs(s.format, size, v),
                ...(s.format.script && {
                  "baseline-shift": s.format.script === "super" ? "super" : "sub",
                }),
              },
              [cased(s.text)],
            )
          : cased(s.text),
      ),
    ]);
  });
}
