/** Collects shapes in named groups and turns them into a vector asset. */
import type { IdFactory, VectorNode } from "@rune/document";

/** Shapes one drawing may hold; the document allows 5000 in a group. */
export const MAX_SHAPES = 4000;

export const n = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 || 0 : 0);

/** The outline of a line of text from its start on the baseline, at the size asked for. */
export type Lettering = (
  text: string,
  size: number,
  weight: number,
) => { d: string; width: number };

type Paint = NonNullable<VectorNode["fill"]>;
export interface Style {
  fill?: Paint;
  stroke?: Paint;
  strokeWidth?: number;
  strokeDash?: number[];
  opacity?: number;
}
type Body = VectorNode extends infer T ? (T extends VectorNode ? Omit<T, "id"> : never) : never;

export type Point = [number, number];
export const TAU = Math.PI * 2;
export const pathOf = (points: readonly Point[], closed = false) =>
  points.length < 2
    ? ""
    : `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}${closed ? "Z" : ""}`;

export class Sketch {
  readonly nodes: Record<string, VectorNode> = {};
  readonly rootIds: string[] = [];
  private into = this.rootIds;
  private count = 0;
  private readonly ids: IdFactory;
  constructor(ids: IdFactory) {
    this.ids = ids;
  }

  /** Everything `draw` adds goes into one named group. An empty group is left out. */
  group(
    name: string,
    draw: () => void,
    more: Pick<VectorNode, "opacity" | "spot" | "hidden"> = {},
  ) {
    const outer = this.into;
    const children: string[] = [];
    this.into = children;
    draw();
    this.into = outer;
    if (children.length === 0) return;
    const id = this.ids("v");
    this.nodes[id] = { id, type: "group", name: name.slice(0, 120) || "Group", children, ...more };
    outer.push(id);
  }
  add(body: Body) {
    if (this.count >= MAX_SHAPES) return;
    this.count++;
    const id = this.ids("v");
    this.nodes[id] = { id, ...body } as VectorNode;
    this.into.push(id);
  }
  path(d: string, style: Style, name?: string) {
    if (!d || d.length > 200_000) return;
    this.add({
      type: "path",
      d,
      fill: "none",
      ...style,
      ...(style.stroke && { strokeLinecap: "round", strokeLinejoin: "round" }),
      ...(name && { name: name.slice(0, 120) }),
    });
  }
  line(x1: number, y1: number, x2: number, y2: number, style: Style) {
    this.add({
      type: "line",
      x1: n(x1),
      y1: n(y1),
      x2: n(x2),
      y2: n(y2),
      strokeLinecap: "butt",
      ...style,
    });
  }
  rect(x: number, y: number, width: number, height: number, style: Style, name?: string) {
    if (width <= 0 || height <= 0) return;
    this.add({
      type: "rect",
      x: n(x),
      y: n(y),
      width: n(width),
      height: n(height),
      ...style,
      ...(name && { name: name.slice(0, 120) }),
    });
  }
}

/** Lines across a shape, kept inside it. `angle` in degrees. Rings follow the even-odd rule. */
export function hatch(rings: readonly (readonly Point[])[], angle: number, gap: number): string {
  const a = (angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  // Turned so that the lines run along x.
  const turned = rings.map((r) => r.map(([x, y]): Point => [x * cos + y * sin, y * cos - x * sin]));
  const ys = turned.flat().map((p) => p[1]);
  if (ys.length < 3 || !(gap > 0)) return "";
  const [low, high] = [Math.min(...ys), Math.max(...ys)];
  const step = Math.max(gap, (high - low) / 400);
  let d = "";
  // Lines lie on one raster for the whole chart, so neighbouring marks do not look torn.
  for (let k = Math.ceil(low / step); k * step < high; k++) {
    const y = k * step + 1e-4;
    const cuts: number[] = [];
    for (const ring of turned) {
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i] as Point;
        const q = ring[(i + 1) % ring.length] as Point;
        if (p[1] > y !== q[1] > y) cuts.push(p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]));
      }
    }
    cuts.sort((u, v) => u - v);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      const [from, to] = [cuts[i] as number, cuts[i + 1] as number];
      if (to - from < 0.5) continue;
      d += `M${n(from * cos - y * sin)} ${n(from * sin + y * cos)}L${n(to * cos - y * sin)} ${n(to * sin + y * cos)}`;
    }
  }
  return d;
}
