/**
 * Formatted text: the markup of its ranges, lines and lists, and the type settings that are more
 * than one plain declaration. Built from the document's checked values only, never from HTML.
 */
import {
  DECORATION_STYLE_VALUES,
  FONT_CAPS_VALUES,
  type FontFeatures,
  type RuneNode,
  type StyleProps,
  type TextFormat,
  type TextRun,
  type TextSegment,
  textLines,
  textSegments,
} from "@rune/document";
import { type ElementNode, element, firstStrong } from "@rune/graphics";
import type { Band, ScreenSize } from "./editorial/around.ts";
import { madeOf } from "./editorial/made.ts";
import type { SetLine } from "./editorial/paragraph.ts";
import { axisSettings, weightOf } from "./font-axes.ts";

interface Values {
  color(value: unknown): string | null;
  font(value: unknown): string | null;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const short = (v: number) => String(Math.round(v * 10000) / 10000);

export const PLAIN_LINK = { rel: "noopener noreferrer" } as const;
/** Superscript and subscript: smaller, and moved without pushing the lines apart. */
export const SCRIPT_SCALE = 0.65;

/** The look of one range as declarations. Tags bring defaults of their own, so those are undone. */
export function runDecls(f: TextFormat, v: Values): string[] {
  const out: string[] = [];
  if (finite(f.weight)) out.push(`font-weight:${f.weight}`);
  if (f.italic !== undefined) out.push(`font-style:${f.italic ? "italic" : "normal"}`);
  const lines = [...(f.underline ? ["underline"] : []), ...(f.strike ? ["line-through"] : [])];
  if (lines.length > 0) out.push(`text-decoration:${lines.join(" ")}`);
  else if (f.href) out.push("text-decoration:none");
  const ink = v.color(f.color);
  if (ink) out.push(`color:${ink}`, `-webkit-text-fill-color:${ink}`);
  else if (f.highlight) out.push("color:inherit");
  const mark = v.color(f.highlight);
  if (mark) {
    out.push(
      `background-color:${mark}`,
      "-webkit-box-decoration-break:clone",
      "box-decoration-break:clone",
    );
  }
  const family = v.font(f.font);
  if (family) out.push(`font-family:${family}`);
  const script = f.script === "super" || f.script === "sub" ? f.script : null;
  const scale = (finite(f.scale) ? f.scale : 1) * (script ? SCRIPT_SCALE : 1);
  if (scale !== 1) out.push(`font-size:${Number(scale.toFixed(8))}em`);
  if (script) out.push(`vertical-align:${script}`, "line-height:0");
  return out;
}

/** One element says as much of the meaning as HTML has words for; the rest is style. */
function runTag(f: TextFormat): string {
  if (f.href) return "a";
  if (f.script === "super") return "sup";
  if (f.script === "sub") return "sub";
  if (f.highlight) return "mark";
  if ((f.weight ?? 0) >= 600) return "strong";
  if (f.italic) return "em";
  if (f.strike) return "s";
  return "span";
}

export interface TextMarkup {
  color(value: unknown): string | null;
  font(value: unknown): string | null;
  href(href: string): string;
  /** Number the ranges, so that the canvas and measuring can find them again. */
  marks: boolean;
  /**
   * The direction of the element when its words decided it: a paragraph that begins the other way
   * then says so itself.
   */
  paragraphs?: "ltr" | "rtl" | undefined;
}

export interface TextContent {
  text: string;
  runs?: readonly TextRun[] | undefined;
  list?: "bullet" | "number" | undefined;
  /** Lines the text is already set in. */
  lines?: readonly SetLine[] | undefined;
  /** What is held free beside the words where the browser breaks the lines. */
  around?: Readonly<Partial<Record<ScreenSize, readonly Band[]>>> | undefined;
}

type Piece = ElementNode | string;

/** Two empty boxes for each band, which the stylesheet makes as large as what is in the way. */
export const bandCount = (around: TextContent["around"]): number =>
  Math.max(0, ...Object.values(around ?? {}).map((bands) => bands.length));

/** The children of a text element. Plain one-line text stays one plain string. */
export function textChildren(content: TextContent, options: TextMarkup): Piece[] {
  const pieces = ownChildren(content, options);
  const held = Array.from({ length: 2 * bandCount(content.around) }, () =>
    element("span", { class: "rw", "aria-hidden": "true" }),
  );
  if (held.length === 0) return pieces;
  const first = pieces[0];
  // Inside the first item, since a list holds nothing but items.
  if (typeof first !== "object" || !/^rli?$/.test(String(first.attrs.class)))
    return [...held, ...pieces];
  return [{ ...first, children: [...held, ...first.children] }, ...pieces.slice(1)];
}

function ownChildren(content: TextContent, options: TextMarkup): Piece[] {
  const { text, runs, list } = content;
  let index = 0;
  let last: TextFormat | undefined;
  const piece = (s: TextSegment): Piece => {
    if (!s.format) return s.text;
    // A range that spans several lines keeps its number.
    if (last !== undefined && last !== s.format) index++;
    last = s.format;
    const attrs: Record<string, string> = {};
    if (s.format.href) Object.assign(attrs, { href: options.href(s.format.href) }, PLAIN_LINK);
    const decls = runDecls(s.format, options);
    if (decls.length > 0) attrs.style = decls.join(";");
    if (options.marks) attrs["data-rune-run"] = String(index);
    return element(runTag(s.format), attrs, [s.text]);
  };
  if (content.lines) return setLines(content, content.lines, piece, options.paragraphs);
  if (!list && !text.includes("\n")) {
    return runs?.length ? textSegments(text, runs).map(piece) : [text];
  }
  return textLines(text, runs).map((line) =>
    element(
      list ? "li" : "span",
      paragraphAttrs(list, line.map((s) => s.text).join(""), options.paragraphs),
      line.length > 0 ? line.map(piece) : [element("br")],
    ),
  );
}

function paragraphAttrs(
  list: TextContent["list"],
  words: string,
  around: "ltr" | "rtl" | undefined,
): Record<string, string> {
  const attrs: Record<string, string> = { class: list ? "rli" : "rl" };
  const own = around && firstStrong(words);
  if (own && own !== around) {
    attrs.dir = own;
    // Its marker stands on the other side, which needs the same room.
    if (list) attrs.style = "margin-inline-start:1.5em";
  }
  return attrs;
}

/** Every line as its own block, inside the paragraph or item it belongs to. */
function setLines(
  { text, runs, list, around: held }: TextContent,
  lines: readonly SetLine[],
  piece: (s: TextSegment) => Piece,
  around: "ltr" | "rtl" | undefined,
): Piece[] {
  // Cut from whole ranges, so that a range over several lines stays one range.
  const segments = textSegments(text, runs);
  let index = 0;
  let from = 0;
  const cut = (start: number, end: number): TextSegment[] => {
    const out: TextSegment[] = [];
    while (index < segments.length) {
      const s = segments[index]!;
      const stop = from + s.text.length;
      const a = Math.max(from, start);
      const b = Math.min(stop, end);
      if (a < b) out.push({ ...s, text: s.text.slice(a - from, b - from) });
      if (stop > end) break;
      from = stop;
      index++;
    }
    return out;
  };
  const paragraphs: ElementNode[] = [];
  let current: ElementNode | null = null;
  let last = 0;
  // An item moves as a whole, so that its marker stays beside its first line.
  let moved = { left: 0, right: 0 };
  // The lines are joined again on other screen sizes.
  const joined = Boolean(held?.tablet || held?.mobile);
  for (const line of lines) {
    if (!current || text.slice(last, line.start).includes("\n")) {
      const stop = text.indexOf("\n", line.start);
      const words = text.slice(line.start, stop < 0 ? text.length : stop);
      // A box that starts inside a paragraph was told its direction by that paragraph's start.
      const whole = line.start === 0 || text[line.start - 1] === "\n";
      current = element(
        list ? "li" : "span",
        paragraphAttrs(list, words, whole ? around : undefined),
        [],
      );
      moved = { left: (list && line.left) || 0, right: (list && line.right) || 0 };
      if (moved.left || moved.right) current.attrs.style = itemMargins(current, moved);
      paragraphs.push(current);
    } else if (joined && line.start > last) current.children.push(" ");
    last = line.end;
    const pieces = cut(line.start, line.end).map(piece);
    current.children.push(
      element(
        "span",
        {
          class: line.hyphen ? "rln rln-h" : "rln",
          ...lineStyle(line, moved),
        },
        pieces.length > 0 ? pieces : [element("br")],
      ),
    );
  }
  return paragraphs;
}

interface Ends {
  left: number;
  right: number;
}
function lineStyle(line: SetLine, moved: Ends): { style?: string } {
  const px = (v: number) => `${Math.round(v * 100) / 100}px`;
  const [left, right] = [(line.left ?? 0) - moved.left, (line.right ?? 0) - moved.right];
  const decls = [
    ...(line.spacing !== null ? [`word-spacing:${line.spacing}px`] : []),
    ...(left ? [`margin-left:${px(left)}`] : []),
    ...(right ? [`margin-right:${px(right)}`] : []),
    ...(line.above ? [`padding-top:${px(line.above)}`] : []),
  ];
  return decls.length > 0 ? { style: decls.join(";") } : {};
}
function itemMargins(item: ElementNode, { left, right }: Ends): string {
  // One that runs the other way has the room for its marker as a margin (paragraphAttrs).
  const room = (side: "ltr" | "rtl") => (item.attrs.dir === side ? "1.5em + " : "");
  return `margin-left:calc(${room("ltr")}${left}px);margin-right:calc(${room("rtl")}${right}px)`;
}

export const contentOfText = (
  node: Extract<RuneNode, { type: "text" | "heading" }>,
): TextContent => ({
  text: node.props.text,
  runs: node.props.runs,
  ...(node.type === "text" && { list: node.props.list }),
  lines: madeOf(node)?.lines,
  around: madeOf(node)?.around,
});

export const textTag = (node: Extract<RuneNode, { type: "text" | "heading" }>): string =>
  node.type === "heading"
    ? `h${node.props.level}`
    : node.props.list
      ? node.props.list === "number"
        ? "ol"
        : "ul"
      : (node.props.tag ?? "p");

/** Lists need room for their markers. */
export const textClass = (node: RuneNode): string | null =>
  node.type === "text" && node.props.list ? "rt" : null;

export const TEXT_PRELUDE = [
  // Lines a person ended with Enter, and the items of a list.
  ".rl{display:block}",
  ".rl+.rl,.rli+.rli{margin-top:var(--line-gap,0)}",
  ".rt{padding-inline-start:1.5em}",
];

const FEATURES: [Exclude<keyof FontFeatures, "sets">, string[]][] = [
  ["ligatures", ["liga", "clig"]],
  ["rareLigatures", ["dlig"]],
  ["tabular", ["tnum"]],
  ["oldstyle", ["onum"]],
  ["fractions", ["frac"]],
  ["slashedZero", ["zero"]],
];

export function featureSettings(f: FontFeatures | undefined): string | null {
  if (typeof f !== "object" || f === null) return null;
  const parts = FEATURES.flatMap(([key, tags]) =>
    typeof f[key] === "boolean" ? tags.map((tag) => `"${tag}" ${f[key] ? 1 : 0}`) : [],
  );
  for (const set of Array.isArray(f.sets) ? f.sets : []) {
    if (Number.isInteger(set) && set >= 1 && set <= 20) {
      parts.push(`"ss${String(set).padStart(2, "0")}" 1`);
    }
  }
  return parts.length > 0 ? parts.join(",") : null;
}

/** Type settings of an element. They follow the plain declarations, which they refine. */
export function textDecls(props: StyleProps, color: Values["color"]): string[] {
  const out: string[] = [];
  if (FONT_CAPS_VALUES.some((v) => v === props.fontCaps)) {
    out.push(`font-variant-caps:${props.fontCaps}`);
  }
  if (DECORATION_STYLE_VALUES.some((v) => v === props.decorationStyle)) {
    out.push(`text-decoration-style:${props.decorationStyle}`);
  }
  if (finite(props.decorationThickness)) {
    out.push(`text-decoration-thickness:${props.decorationThickness}em`);
  }
  if (finite(props.decorationOffset)) {
    out.push(`text-underline-offset:${props.decorationOffset}em`);
  }
  const line = color(props.decorationColor);
  if (line) out.push(`text-decoration-color:${line}`);
  if (props.fontFeatures) {
    out.push(`font-feature-settings:${featureSettings(props.fontFeatures) ?? "normal"}`);
  }
  if (props.fontAxes) {
    const weight = weightOf(props);
    if (weight !== props.fontWeight) out.push(`font-weight:${weight}`);
    out.push(`font-variation-settings:${axisSettings(props.fontAxes) ?? "normal"}`);
  }
  if (finite(props.paragraphSpacing)) out.push(`--line-gap:${props.paragraphSpacing}em`);
  if (finite(props.textColumns)) {
    out.push(`column-count:${props.textColumns > 1 ? props.textColumns : "auto"}`);
  }
  if (finite(props.lineClamp)) {
    out.push(
      "display:-webkit-box",
      "-webkit-box-orient:vertical",
      `-webkit-line-clamp:${props.lineClamp}`,
      "overflow:hidden",
    );
  }
  const stroke = props.textStroke;
  const edge = stroke && finite(stroke.width) ? color(stroke.color) : null;
  if (stroke && edge) out.push(`-webkit-text-stroke:${stroke.width}px ${edge}`);
  return out;
}

const PAINTS = ["image", "size", "position", "repeat"] as const;

/**
 * Letters filled with a gradient. It lies above the element's own paints and is cut out by the
 * letters, while those paints keep filling the box.
 */
export function gradientTextDecls(
  props: StyleProps,
  background: string[],
  color: Values["color"],
): string[] {
  const g = props.textGradient;
  if (!g) return background;
  if (g === "none") {
    const own = background.some((d) => d.startsWith("background-image:"));
    return [
      ...(own ? background : ["background-image:none"]),
      "-webkit-background-clip:border-box",
      "background-clip:border-box",
      "-webkit-text-fill-color:currentcolor",
    ];
  }
  const stops = g.stops.flatMap((s) => {
    const c = color(s.color);
    return c === null || !finite(s.at) ? [] : [`${c} ${s.at}%`];
  });
  if (stops.length < 2) return background;
  const first = {
    image:
      g.type === "linear"
        ? `linear-gradient(${g.angle ?? 180}deg, ${stops.join(", ")})`
        : `radial-gradient(circle, ${stops.join(", ")})`,
    size: "auto",
    position: "center",
    repeat: "no-repeat",
  };
  // The background colour is cut out like the last paint, so there is always one behind the text.
  const plain = {
    image: "linear-gradient(transparent, transparent)",
    size: "auto",
    position: "center",
    repeat: "no-repeat",
  };
  const rest = background.filter((d) => !PAINTS.some((p) => d.startsWith(`background-${p}:`)));
  const decls = PAINTS.map((p) => {
    const own = background.find((d) => d.startsWith(`background-${p}:`));
    const under = own && !own.endsWith(":none") ? own.slice(own.indexOf(":") + 1) : plain[p];
    return `background-${p}:${first[p]}, ${under}`;
  });
  // Blend modes are listed per paint too.
  const blended = rest.map((d) =>
    d.startsWith("background-blend-mode:")
      ? `background-blend-mode:normal, ${d.slice("background-blend-mode:".length)}`
      : d,
  );
  // Lists of clips repeat, so every paint of the box is named.
  const count = splitTop(decls[0]!.slice("background-image:".length)).length;
  const clip = ["text", ...Array.from({ length: count - 1 }, () => "border-box")].join(", ");
  return [
    ...decls,
    ...blended,
    `-webkit-background-clip:${clip}`,
    `background-clip:${clip}`,
    "-webkit-text-fill-color:transparent",
  ];
}

/** Splits a CSS list at its outer commas. */
function splitTop(list: string): string[] {
  const out = [""];
  let depth = 0;
  let quoted = false;
  for (const c of list) {
    if (c === '"') quoted = !quoted;
    if (!quoted && c === "(") depth++;
    if (!quoted && c === ")") depth--;
    if (!quoted && depth === 0 && c === ",") out.push("");
    else out[out.length - 1] += c;
  }
  return out;
}
