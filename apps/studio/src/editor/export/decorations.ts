/** Lines under and through text, drawn where and as thick as the browser draws them. */
import { type Item, type Paint, type PathOp, type Rgba, rect } from "@rune/print";

export interface DecoratedLine {
  /** Which lines, as in CSS: `underline`, `line-through` or both. */
  kinds: string;
  style: string;
  thickness?: number | undefined;
  offset?: number | undefined;
  /** Left end and baseline of the text. */
  x: number;
  y: number;
  width: number;
  size: number;
  /** How far the font reaches above the baseline, as a share of its size. */
  ascent: number;
  colour: Rgba;
  paint?: Exclude<Paint, { type: "solid" }> | undefined;
  /** A colour of the line's own. */
  own: Rgba | null;
  letters: readonly (readonly PathOp[])[];
}

/** Where a letter crosses a band, from its left to its right edge there. */
function crossing(path: readonly PathOp[], top: number, bottom: number): [number, number] | null {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  let [px, py] = [0, 0];
  const line = (x: number, y: number) => {
    const [y0, y1] = [Math.min(py, y), Math.max(py, y)];
    if (y1 >= top && y0 <= bottom) {
      const at = (v: number) => (y === py ? px : px + ((x - px) * (v - py)) / (y - py));
      const from = at(Math.max(y0, Math.min(y1, top)));
      const to = at(Math.max(y0, Math.min(y1, bottom)));
      const ends = y === py ? [px, x] : [from, to];
      low = Math.min(low, ...ends);
      high = Math.max(high, ...ends);
    }
    [px, py] = [x, y];
  };
  for (const op of path) {
    if (op[0] === "M") [px, py] = [op[1], op[2]];
    else if (op[0] === "L") line(op[1], op[2]);
    else if (op[0] === "C") {
      const [x0, y0] = [px, py];
      for (let i = 1; i <= 8; i++) {
        const t = i / 8;
        const u = 1 - t;
        const at = (a: number, b: number, c: number, d: number) =>
          u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
        line(at(x0, op[1], op[3], op[5]), at(y0, op[2], op[4], op[6]));
      }
    }
  }
  return high >= low ? [low, high] : null;
}

/** The parts of an underline that are left where letters reach through it. */
export function gaps(
  x: number,
  width: number,
  letters: DecoratedLine["letters"],
  top: number,
  thickness: number,
): [number, number][] {
  const room = Math.min(thickness, 13);
  const cuts = letters
    .flatMap((path) => crossing(path, top, top + thickness) ?? [])
    .reduce<[number, number][]>((out, v, i, all) => {
      if (i % 2) out.push([all[i - 1]! - room, v + room]);
      return out;
    }, [])
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let from = x;
  for (const [low, high] of cuts) {
    if (low > from) out.push([from, Math.min(low, x + width)]);
    from = Math.max(from, high);
  }
  if (from < x + width) out.push([from, x + width]);
  return out.filter(([a, b]) => b - a > 0.01);
}

export function decorate(line: DecoratedLine): Item[] {
  const { x, y, width, size, kinds, style } = line;
  const colour = line.own ?? line.colour;
  const thickness = Math.max(1, line.thickness ?? size / 10);
  const fill: Paint = line.paint && !line.own ? line.paint : { type: "solid", colour };
  const draw = (top: number, spans: [number, number][]): Item[] => {
    const middle = top + thickness / 2;
    if (style === "dotted" || style === "dashed") {
      const dash = style === "dotted" ? [0.001, thickness * 2] : [thickness * 3, thickness * 2];
      return spans.map(([a, b]) => ({
        type: "path",
        path: [
          ["M", a + (style === "dotted" ? thickness / 2 : 0), middle],
          ["L", b, middle],
        ],
        stroke: { colour, width: thickness, dash, cap: style === "dotted" ? 1 : 0 },
      }));
    }
    if (style === "wavy") {
      const step = thickness * 3;
      const path: PathOp[] = [["M", x, middle]];
      for (let at = x, up = -1; at < x + width; at += step, up = -up) {
        const high = middle + up * step;
        path.push(["C", at + step / 2, high, at + step / 2, high, at + step, middle]);
      }
      return [
        {
          type: "group",
          clip: { path: rect(x, top - step, width, step * 3) },
          items: [{ type: "path", path, stroke: { colour, width: thickness } }],
        },
      ];
    }
    const rows = style === "double" ? [top, top + thickness * 2] : [top];
    return rows.map((row) => ({
      type: "path",
      path: spans.flatMap(([a, b]) => rect(a, row, b - a, thickness)),
      fill,
    }));
  };
  const out: Item[] = [];
  if (kinds.includes("underline")) {
    const top = y + (line.offset ?? Math.max(1, Math.ceil(thickness / 2)));
    const spans: [number, number][] =
      style === "wavy" ? [[x, x + width]] : gaps(x, width, line.letters, top, thickness);
    out.push(...draw(top, spans));
  }
  if (kinds.includes("line-through")) {
    out.push(...draw(y - (line.ascent * size) / 3 - thickness / 2, [[x, x + width]]));
  }
  return out;
}
