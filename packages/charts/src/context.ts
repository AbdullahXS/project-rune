/** What every kind of chart is drawn with: paints, text that fits, markers and the legend. */
import type { Chart } from "@rune/document";
import {
  hatch,
  type Lettering,
  n,
  type Point,
  pathOf,
  type Sketch,
  type Style,
  TAU,
} from "./sketch.ts";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Resolve = (color: string) => string;
/** As the document stores a paint: a colour, or a link to one of the project. */
type ColorValue = string | { token: string };
export const paintOf = (c: string): ColorValue => (c.startsWith("#") ? c : { token: c });

const DASHES: (number[] | undefined)[] = [undefined, [7, 5], [2, 4], [12, 4, 2, 4]];
const ANGLES = [null, 45, -45, "cross", 0, 90] as const;

export function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

export interface Write {
  size?: number;
  weight?: number;
  anchor?: "start" | "middle" | "end";
  rotate?: number;
  color?: string;
  /** Longer text is shortened with an ellipsis. */
  max?: number;
}

/** Corners of the marker of a series; the first is round and has none. */
function markerPoints(shape: number, x: number, y: number, r: number): Point[] {
  const around = (count: number, turn: number, size: number): Point[] =>
    Array.from({ length: count }, (_, i) => {
      const a = turn - Math.PI / 2 + (i / count) * TAU;
      return [x + size * Math.cos(a), y + size * Math.sin(a)];
    });
  if (shape === 1) return around(4, Math.PI / 4, r * 1.25);
  if (shape === 2) return around(3, 0, r * 1.35);
  if (shape === 3) return around(4, 0, r * 1.35);
  if (shape === 4) return around(3, Math.PI, r * 1.35);
  return around(6, 0, r * 1.15);
}

export class Context {
  readonly chart: Chart;
  readonly out: Sketch;
  readonly letters: Lettering;
  readonly resolve: Resolve;
  private readonly taken: Box[] = [];
  constructor(chart: Chart, out: Sketch, letters: Lettering, resolve: Resolve) {
    this.chart = chart;
    this.out = out;
    this.letters = letters;
    this.resolve = resolve;
  }
  get size() {
    return this.chart.textSize;
  }
  color(i: number): string {
    return this.chart.colors[i % this.chart.colors.length] as string;
  }
  fill = (i: number) => paintOf(this.color(i));
  get ground() {
    return paintOf(this.chart.ground);
  }
  /** Text that can be read on a filled mark. */
  inkOn(i: number): string {
    return luminance(this.resolve(this.color(i))) > 0.36 ? "#111111" : "#ffffff";
  }
  width(text: string, size = this.size, weight = 400) {
    return this.letters(text, size, weight).width;
  }
  fit(text: string, max: number, size = this.size, weight = 400): string {
    if (this.width(text, size, weight) <= max) return text;
    let [low, high] = [0, text.length];
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.width(`${text.slice(0, mid).trimEnd()}…`, size, weight) <= max) low = mid;
      else high = mid - 1;
    }
    return low ? `${text.slice(0, low).trimEnd()}…` : "";
  }
  /** `y` is the baseline. Every line of text is one shape, named by its words. */
  write(text: string, x: number, y: number, look: Write = {}) {
    const { size = this.size, weight = 400, anchor = "start", rotate = 0 } = look;
    const shown = look.max === undefined ? text : this.fit(text, look.max, size, weight);
    if (!shown.trim()) return;
    const { d, width } = this.letters(shown, size, weight);
    const back = anchor === "middle" ? width / 2 : anchor === "end" ? width : 0;
    const a = (rotate * Math.PI) / 180;
    if (!d) return;
    this.out.add({
      type: "path",
      d,
      name: shown.slice(0, 120),
      fill: paintOf(look.color ?? this.chart.text),
      transform: {
        x: n(x - back * Math.cos(a)),
        y: n(y - back * Math.sin(a)),
        rotate,
        scaleX: 1,
        scaleY: 1,
      },
    });
  }
  /** Claims room for a label. False when another label is there already. */
  claim(box: Box): boolean {
    const hit = this.taken.some(
      (b) => box.x < b.x + b.w && b.x < box.x + box.w && box.y < b.y + b.h && b.y < box.y + box.h,
    );
    if (!hit) this.taken.push(box);
    return !hit;
  }
  dash(i: number): Pick<Style, "strokeDash"> {
    const dash = this.chart.patterns ? DASHES[i % DASHES.length] : undefined;
    return dash ? { strokeDash: dash.map((v) => (v * this.lineWidth) / 2) } : {};
  }
  get lineWidth() {
    return this.chart.lineWidth ?? 2;
  }
  /** Lines over a filled mark, different for each series. */
  texture(i: number, rings: readonly (readonly Point[])[]) {
    const angle = this.chart.patterns ? ANGLES[i % ANGLES.length] : null;
    if (angle === null || angle === undefined) return;
    const gap = Math.max(5, this.size * 0.6);
    const d =
      angle === "cross"
        ? hatch(rings, 45, gap * 1.4) + hatch(rings, -45, gap * 1.4)
        : hatch(rings, angle, gap);
    this.out.path(d, { stroke: this.ground, strokeWidth: 1.25, opacity: 0.55 }, "Hatching");
  }
  marker(i: number, x: number, y: number, r: number, name?: string) {
    const shape = this.chart.patterns ? i % 6 : 0;
    const style = {
      fill: this.fill(i),
      stroke: this.ground,
      strokeWidth: n(Math.min(2, r / 2)),
      ...(name && { name: name.slice(0, 120) }),
    };
    if (shape === 0) {
      this.out.add({ type: "ellipse", cx: n(x), cy: n(y), rx: n(r), ry: n(r), ...style });
    } else {
      this.out.add({ type: "path", d: pathOf(markerPoints(shape, x, y, r), true), ...style });
    }
  }

  /** The sign that stands for a series in the legend. Returns its width. */
  private key(i: number, x: number, middle: number): number {
    const s = this.size;
    const { type } = this.chart;
    if (type === "line") {
      this.out.line(x, middle, x + s * 1.8, middle, {
        stroke: this.fill(i),
        strokeWidth: this.lineWidth,
        ...this.dash(i),
      });
      if ((this.chart.marker ?? 4) > 0) this.marker(i, x + s * 0.9, middle, Math.min(s * 0.36, 6));
      return s * 1.8;
    }
    if (type === "scatter") this.marker(i, x + s * 0.45, middle, s * 0.42);
    else {
      const ring: Point[] = [
        [x, middle - s * 0.45],
        [x + s * 0.9, middle - s * 0.45],
        [x + s * 0.9, middle + s * 0.45],
        [x, middle + s * 0.45],
      ];
      this.out.rect(x, middle - s * 0.45, s * 0.9, s * 0.9, { fill: this.fill(i) });
      this.texture(i, [ring]);
    }
    return s * 0.9;
  }
  private keyWidth() {
    return this.size * (this.chart.type === "line" ? 1.8 : 0.9);
  }
  /** Draws the legend at its side of `area` and returns what is left. */
  legend(names: { name: string; index: number }[], area: Box): Box {
    const { legend } = this.chart;
    if (names.length < 2 || legend === "none" || legend === "beside") return area;
    const s = this.size;
    const [gap, between, line] = [s * 0.5, s * 1.4, s * 1.7];
    const key = this.keyWidth();
    if (legend === "right") {
      const limit = area.w * 0.35;
      const widest = Math.min(limit, Math.max(...names.map((e) => this.width(e.name))) + key + gap);
      const x = area.x + area.w - widest;
      this.out.group("Legend", () => {
        names.forEach((e, i) => {
          const middle = area.y + s * 0.7 + i * line;
          if (middle > area.y + area.h) return;
          this.key(e.index, x, middle);
          this.write(e.name, x + key + gap, middle + s * 0.35, { max: widest - key - gap });
        });
      });
      return { ...area, w: area.w - widest - between };
    }
    const rows: { name: string; index: number; x: number; row: number }[] = [];
    let [x, row] = [0, 0];
    for (const e of names) {
      const name = this.fit(e.name, area.w - key - gap);
      const w = key + gap + this.width(name);
      if (x > 0 && x + w > area.w) [x, row] = [0, row + 1];
      rows.push({ name, index: e.index, x, row });
      x += w + between;
    }
    const height = (row + 1) * line;
    const top = legend === "top" ? area.y : area.y + area.h - height + s * 0.4;
    this.out.group("Legend", () => {
      for (const e of rows) {
        const middle = top + e.row * line + s * 0.6;
        this.key(e.index, area.x + e.x, middle);
        this.write(e.name, area.x + e.x + key + gap, middle + s * 0.35);
      }
    });
    const taken = height + s * 0.4;
    return { ...area, y: legend === "top" ? area.y + taken : area.y, h: area.h - taken };
  }
}
