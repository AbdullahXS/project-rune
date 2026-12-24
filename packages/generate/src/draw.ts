/** Builds an editable vector asset shape by shape. */
import type { IdFactory, VectorAsset, VectorNode } from "@rune/document";

export type ColorValue = string | { token: string };
export type Ink = number | "none";

export interface Style {
  fill?: Ink;
  stroke?: Ink;
  width?: number;
  opacity?: number;
}

type Shape = Style & { name?: string } & (
    | { d: string }
    | { rect: [number, number, number, number, number?] }
    | { oval: [number, number, number, number] }
  );

export const MAX_SHAPES = 3000;

/** Two decimals, and never anything but a number. */
export const n = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 || 0 : 0);

export class Drawing {
  readonly shapes: Shape[] = [];
  private readonly inks: number;
  readonly width: number;
  readonly height: number;
  private readonly colors: readonly ColorValue[];
  constructor(width: number, height: number, colors: readonly ColorValue[]) {
    this.width = width;
    this.height = height;
    this.colors = colors;
    this.inks = Math.max(1, colors.length - 1);
  }
  /** The nth ink, going round; 0 is the first colour after the ground. */
  ink(i: number): number {
    return this.colors.length > 1 ? 1 + (((i % this.inks) + this.inks) % this.inks) : 0;
  }
  private add(shape: Shape) {
    if (this.shapes.length < MAX_SHAPES) this.shapes.push(shape);
  }
  ground(on = true) {
    if (on) this.add({ name: "Ground", rect: [0, 0, this.width, this.height], fill: 0 });
  }
  path(d: string, style: Style, name?: string) {
    if (d && d.length < 200_000) this.add({ d, ...style, ...(name && { name }) });
  }
  line(d: string, stroke: number, width: number, opacity?: number) {
    this.path(d, { fill: "none", stroke, width, ...(opacity !== undefined && { opacity }) });
  }
  poly(points: readonly (readonly [number, number])[], style: Style) {
    this.path(polygon(points), style);
  }
  rect(x: number, y: number, w: number, h: number, style: Style, radius?: number) {
    if (w > 0 && h > 0) this.add({ rect: [x, y, w, h, radius], ...style });
  }
  circle(cx: number, cy: number, r: number, style: Style) {
    if (r > 0) this.add({ oval: [cx, cy, r, r], ...style });
  }
  oval(cx: number, cy: number, rx: number, ry: number, style: Style) {
    if (rx > 0 && ry > 0) this.add({ oval: [cx, cy, rx, ry], ...style });
  }

  asset(name: string, ids: IdFactory): VectorAsset {
    const paint = (ink: Ink) => (ink === "none" ? ink : (this.colors[ink] ?? this.colors[0]!));
    const nodes: VectorAsset["nodes"] = {};
    const rootIds: string[] = [];
    for (const shape of this.shapes) {
      const id = ids("v");
      const base = {
        id,
        fill: paint(shape.fill ?? (shape.stroke === undefined ? this.ink(0) : "none")),
        ...(shape.name && { name: shape.name }),
        ...(shape.stroke !== undefined && {
          stroke: paint(shape.stroke),
          strokeWidth: Math.min(1000, Math.max(0, n(shape.width ?? 2))),
          strokeLinecap: "round" as const,
          strokeLinejoin: "round" as const,
        }),
        ...(shape.opacity !== undefined && { opacity: Math.min(1, Math.max(0, n(shape.opacity))) }),
      };
      let node: VectorNode;
      if ("d" in shape) node = { ...base, type: "path", d: shape.d };
      else if ("rect" in shape) {
        const [x, y, w, h, r] = shape.rect;
        node = {
          ...base,
          type: "rect",
          x: n(x),
          y: n(y),
          width: n(w),
          height: n(h),
          ...(r ? { rx: n(r) } : {}),
        };
      } else {
        const [cx, cy, rx, ry] = shape.oval;
        node = { ...base, type: "ellipse", cx: n(cx), cy: n(cy), rx: n(rx), ry: n(ry) };
      }
      nodes[id] = node;
      rootIds.push(id);
    }
    return {
      id: ids("a"),
      kind: "vector",
      name,
      viewBox: [0, 0, this.width, this.height],
      nodes,
      rootIds,
      origin: "generated",
    };
  }
}

export type Point = [number, number];
export const TAU = Math.PI * 2;
export const polar = (cx: number, cy: number, r: number, a: number): Point => [
  cx + r * Math.cos(a),
  cy + r * Math.sin(a),
];
const at = ([x, y]: readonly [number, number]) => `${n(x)} ${n(y)}`;

export const polygon = (points: readonly (readonly [number, number])[]) =>
  points.length < 2 ? "" : `M${points.map(at).join("L")}Z`;

export const polyline = (points: readonly (readonly [number, number])[]) =>
  points.length < 2 ? "" : `M${points.map(at).join("L")}`;

/** A smooth curve through the points (Catmull-Rom as cubics). */
export function curve(points: readonly Point[], closed = false): string {
  const count = points.length;
  if (count < 3) return polyline(points);
  const get = (i: number) =>
    points[closed ? (i + count) % count : Math.min(count - 1, Math.max(0, i))]!;
  let d = `M${at(get(0))}`;
  for (let i = 0; i < (closed ? count : count - 1); i++) {
    const [a, b, c, e] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
    d += `C${at([b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6])} ${at([
      c[0] - (e[0] - b[0]) / 6,
      c[1] - (e[1] - b[1]) / 6,
    ])} ${at(c)}`;
  }
  return closed ? `${d}Z` : d;
}

export function regular(cx: number, cy: number, r: number, sides: number, turn = 0): Point[] {
  return Array.from({ length: sides }, (_, i) =>
    polar(cx, cy, r, turn - Math.PI / 2 + (i / sides) * TAU),
  );
}

export function star(
  cx: number,
  cy: number,
  r: number,
  inner: number,
  points: number,
  turn = 0,
): Point[] {
  return Array.from({ length: points * 2 }, (_, i) =>
    polar(cx, cy, i % 2 ? inner : r, turn - Math.PI / 2 + (i / points) * Math.PI),
  );
}

export function circlePath(cx: number, cy: number, r: number): string {
  return `M${n(cx - r)} ${n(cy)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z`;
}
