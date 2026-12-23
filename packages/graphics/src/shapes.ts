import {
  createId,
  type IdFactory,
  type LiveShape,
  type VectorAsset,
  type VectorNode,
} from "@rune/document";
import { livePath } from "./live.ts";
import type { Point } from "./matrix.ts";
import { formatNumber, type Segment, serializePath } from "./path.ts";

export type Paint = NonNullable<VectorNode["fill"]>;

export interface ShapeOptions {
  ids?: IdFactory | undefined;
  name?: string | undefined;
  fill?: Paint | undefined;
  stroke?: Paint | undefined;
  strokeWidth?: number | undefined;
}

export interface ShapeDefinition {
  id: string;
  name: string;
  keywords: readonly string[];
  /** Editable numeric parameters with their defaults. */
  params: Readonly<Record<string, number>>;
  create(params?: Record<string, number>, options?: ShapeOptions): VectorAsset;
}

const ACCENT: Paint = { token: "color.accent" };

type Drawing = {
  width: number;
  height: number;
  /** Path data, primitives, or shapes whose numbers stay adjustable. */
  parts: (string | Primitive | LiveShape)[];
  /** Drawn as a line instead of a fill. */
  line?: boolean;
};
type Primitive =
  | { type: "rect"; x: number; y: number; width: number; height: number; rx?: number }
  | { type: "ellipse"; cx: number; cy: number; rx: number; ry: number };

const poly = (points: Point[]): string =>
  `${serializePath(points.map((p, i): Segment => ({ type: i === 0 ? "M" : "L", ...p })))}Z`;

const around = (count: number, radius: (i: number) => number, rotate = -90, c = 50): Point[] =>
  Array.from({ length: count }, (_, i) => {
    const a = ((rotate + (360 / count) * i) * Math.PI) / 180;
    return { x: c + radius(i) * Math.cos(a), y: c + radius(i) * Math.sin(a) };
  });

/** A closed Catmull-Rom curve through the points. */
function smoothClosed(points: Point[]): string {
  const n = points.length;
  const at = (i: number) => points[(i + n) % n] as Point;
  const segments: Segment[] = [{ type: "M", ...at(0) }];
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    segments.push({
      type: "C",
      x1: b.x + (c.x - a.x) / 6,
      y1: b.y + (c.y - a.y) / 6,
      x2: c.x - (d.x - b.x) / 6,
      y2: c.y - (d.y - b.y) / 6,
      x: c.x,
      y: c.y,
    });
  }
  return `${serializePath(segments)}Z`;
}

const f = formatNumber;

function define(
  id: string,
  name: string,
  keywords: string[],
  params: Record<string, number>,
  draw: (p: Record<string, number>) => Drawing,
): ShapeDefinition {
  return {
    id,
    name,
    keywords,
    params,
    create(overrides = {}, options = {}) {
      const p: Record<string, number> = { ...params };
      for (const key of Object.keys(params)) {
        const v = overrides[key];
        if (typeof v === "number" && Number.isFinite(v)) p[key] = Math.max(0, Math.min(10000, v));
      }
      const ids = options.ids ?? createId;
      const drawing = draw(p);
      const nodes: VectorAsset["nodes"] = {};
      const rootIds: string[] = [];
      for (const part of drawing.parts) {
        const nodeId = ids("v");
        const paint = drawing.line
          ? {
              fill: "none" as const,
              stroke: options.stroke ?? ACCENT,
              strokeWidth: options.strokeWidth ?? 4,
              strokeLinecap: "round" as const,
              strokeLinejoin: "round" as const,
            }
          : {
              fill: options.fill ?? ACCENT,
              ...(options.stroke !== undefined && {
                stroke: options.stroke,
                strokeWidth: options.strokeWidth ?? 2,
                strokeLinejoin: "round" as const,
              }),
            };
        nodes[nodeId] =
          typeof part === "string"
            ? { id: nodeId, type: "path", d: part, ...paint }
            : "kind" in part
              ? { id: nodeId, type: "path", d: livePath(part), live: part, ...paint }
              : { id: nodeId, ...part, ...paint };
        rootIds.push(nodeId);
      }
      return {
        id: ids("a"),
        kind: "vector",
        name: options.name ?? name,
        viewBox: [0, 0, drawing.width, drawing.height],
        nodes,
        rootIds,
        origin: "generated",
      };
    },
  };
}

const whole = { x: 0, y: 0, width: 100, height: 100 };
const square = (...parts: Drawing["parts"]): Drawing => ({ width: 100, height: 100, parts });
const clampInt = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(n)));

/** A full-width divider: `edge` draws the top side from left to right. */
const divider = (height: number, edge: string): Drawing => ({
  width: 1200,
  height,
  parts: [`M0 ${edge}L1200 ${f(height)}L0 ${f(height)}Z`],
});

export const SHAPES: readonly ShapeDefinition[] = [
  define("rectangle", "Rectangle", ["box"], { width: 160, height: 100 }, (p) => ({
    width: p.width!,
    height: p.height!,
    parts: [{ type: "rect", x: 0, y: 0, width: p.width!, height: p.height! }],
  })),
  define(
    "rounded-rect",
    "Rounded rectangle",
    ["box", "card"],
    { width: 160, height: 100, radius: 16 },
    (p) => ({
      width: p.width!,
      height: p.height!,
      parts: [{ type: "rect", x: 0, y: 0, width: p.width!, height: p.height!, rx: p.radius! }],
    }),
  ),
  define("circle", "Circle", ["round", "dot"], {}, () =>
    square({ type: "ellipse", cx: 50, cy: 50, rx: 50, ry: 50 }),
  ),
  define("ellipse", "Ellipse", ["oval"], { width: 160, height: 100 }, (p) => ({
    width: p.width!,
    height: p.height!,
    parts: [
      { type: "ellipse", cx: p.width! / 2, cy: p.height! / 2, rx: p.width! / 2, ry: p.height! / 2 },
    ],
  })),
  define("pill", "Pill", ["capsule", "tag"], { width: 160, height: 56 }, (p) => ({
    width: p.width!,
    height: p.height!,
    parts: [{ type: "rect", x: 0, y: 0, width: p.width!, height: p.height!, rx: p.height! / 2 }],
  })),
  define("triangle", "Triangle", [], {}, () => square("M50 0L100 100L0 100Z")),
  define("right-triangle", "Right triangle", ["wedge"], {}, () => square("M0 0L100 100L0 100Z")),
  define("diamond", "Diamond", ["rhombus"], {}, () => square("M50 0L100 50L50 100L0 50Z")),
  define("polygon", "Polygon", ["pentagon", "hexagon", "octagon"], { sides: 6 }, (p) =>
    square({ ...whole, kind: "polygon", sides: clampInt(p.sides!, 3, 64), round: 0 }),
  ),
  define("star", "Star", ["rating", "favourite"], { points: 5, inner: 45 }, (p) =>
    square({
      ...whole,
      kind: "star",
      points: clampInt(p.points!, 3, 64),
      depth: 1 - Math.min(100, p.inner!) / 100,
      round: 0,
    }),
  ),
  define("burst", "Burst", ["badge", "seal", "sale"], { points: 16, depth: 14 }, (p) =>
    square({
      ...whole,
      kind: "star",
      points: clampInt(p.points!, 6, 64),
      depth: Math.min(45, p.depth!) / 50,
      round: 0,
    }),
  ),
  define("arrow", "Arrow", ["direction", "next"], { head: 40, thickness: 36 }, (p) => ({
    width: 100,
    height: 60,
    parts: [
      {
        kind: "arrow",
        x: 0,
        y: 0,
        width: 100,
        height: 60,
        head: Math.min(90, p.head!) / 100,
        thickness: Math.min(60, p.thickness!) / 60,
      },
    ],
  })),
  define("double-arrow", "Double arrow", ["resize"], {}, () => ({
    width: 120,
    height: 60,
    parts: [
      {
        kind: "arrow",
        x: 0,
        y: 0,
        width: 120,
        height: 60,
        head: 0.25,
        thickness: 0.4,
        double: true,
      },
    ],
  })),
  define("chevron", "Chevron", ["step", "breadcrumb"], {}, () => ({
    width: 100,
    height: 60,
    parts: ["M0 0L76 0L100 30L76 60L0 60L24 30Z"],
  })),
  define("parallelogram", "Parallelogram", ["slant"], { skew: 24 }, (p) => {
    const s = Math.min(80, p.skew!);
    return { width: 160, height: 100, parts: [`M${f(s)} 0L160 0L${f(160 - s)} 100L0 100Z`] };
  }),
  define("trapezoid", "Trapezoid", [], { inset: 24 }, (p) => {
    const s = Math.min(70, p.inset!);
    return { width: 160, height: 100, parts: [`M${f(s)} 0L${f(160 - s)} 0L160 100L0 100Z`] };
  }),
  define("plus", "Plus", ["cross", "add", "medical"], { thickness: 30 }, (p) => {
    const a = 50 - Math.min(100, p.thickness!) / 2;
    const b = 100 - a;
    return square(
      `M${f(a)} 0L${f(b)} 0L${f(b)} ${f(a)}L100 ${f(a)}L100 ${f(b)}L${f(b)} ${f(b)}L${f(b)} 100L${f(a)} 100L${f(a)} ${f(b)}L0 ${f(b)}L0 ${f(a)}L${f(a)} ${f(a)}Z`,
    );
  }),
  define("ring", "Ring", ["donut", "circle outline"], { thickness: 14 }, (p) =>
    square({
      ...whole,
      kind: "ellipse",
      start: 0,
      sweep: 360,
      inner: 1 - Math.min(49, p.thickness!) / 50,
    }),
  ),
  define("pie", "Pie", ["chart", "slice", "sector"], { share: 75 }, (p) =>
    square({
      ...whole,
      kind: "ellipse",
      start: 0,
      sweep: 3.6 * Math.max(1, Math.min(100, p.share!)),
      inner: 0,
    }),
  ),
  define("gauge", "Gauge", ["progress", "arc", "meter", "chart"], { share: 70 }, (p) =>
    square({
      ...whole,
      kind: "ellipse",
      start: -135,
      sweep: 2.7 * Math.max(1, Math.min(100, p.share!)),
      inner: 0.72,
    }),
  ),
  define("semicircle", "Semicircle", ["half", "arch"], {}, () => ({
    width: 100,
    height: 50,
    parts: ["M0 50A50 50 0 0 1 100 50Z"],
  })),
  define("arch", "Arch", ["window", "frame"], {}, () => ({
    width: 100,
    height: 140,
    parts: ["M0 140L0 50A50 50 0 0 1 100 50L100 140Z"],
  })),
  define("speech-bubble", "Speech bubble", ["chat", "quote", "comment"], { radius: 14 }, (p) => ({
    width: 120,
    height: 100,
    parts: [
      {
        kind: "bubble",
        x: 0,
        y: 0,
        width: 120,
        height: 100,
        radius: Math.min(36, p.radius!),
        side: "bottom",
        at: 0.12,
        tail: 0.24,
        spread: 0.24,
      },
    ],
  })),
  define("heart", "Heart", ["love", "like"], {}, () =>
    square(
      "M50 92C20 70 2 52 2 31C2 16 13 6 27 6C37 6 46 12 50 21C54 12 63 6 73 6C87 6 98 16 98 31C98 52 80 70 50 92Z",
    ),
  ),
  define("cloud", "Cloud", ["weather", "storage"], {}, () => ({
    width: 120,
    height: 80,
    parts: [
      "M30 80C13 80 2 69 2 55C2 42 12 33 24 32C27 14 42 2 60 2C78 2 92 14 96 31C109 32 118 42 118 56C118 70 106 80 92 80Z",
    ],
  })),
  define("drop", "Drop", ["water"], {}, () => ({
    width: 80,
    height: 110,
    parts: ["M40 0C40 0 80 46 80 70A40 40 0 1 1 0 70C0 46 40 0 40 0Z"],
  })),
  define("shield", "Shield", ["security", "trust"], {}, () => ({
    width: 100,
    height: 116,
    parts: ["M50 0L100 18L100 56C100 86 79 106 50 116C21 106 0 86 0 56L0 18Z"],
  })),
  define("blob", "Blob", ["organic", "background"], { points: 7, variation: 28, seed: 1 }, (p) => {
    let state = (Math.round(p.seed!) * 2654435761) >>> 0 || 1;
    const random = () => {
      state ^= state << 13;
      state >>>= 0;
      state ^= state >> 17;
      state ^= state << 5;
      state >>>= 0;
      return state / 0xffffffff;
    };
    const variation = Math.min(60, p.variation!) / 100;
    return square(
      smoothClosed(around(clampInt(p.points!, 3, 24), () => 45 * (1 - variation * random()))),
    );
  }),
  define(
    "wave-divider",
    "Wave divider",
    ["section", "separator"],
    { height: 120, waves: 2 },
    (p) => {
      const h = Math.max(1, p.height!);
      const half = 1200 / (clampInt(p.waves!, 1, 12) * 2);
      let d = `${f(h / 2)}`;
      for (let i = 0; i < 1200 / half - 0.5; i++) {
        const x = i * half;
        const y = i % 2 ? h : 0;
        d += `C${f(x + half / 3)} ${f(y)} ${f(x + (2 * half) / 3)} ${f(y)} ${f(x + half)} ${f(h / 2)}`;
      }
      return divider(h, d);
    },
  ),
  define("curve-divider", "Curve divider", ["section", "separator"], { height: 100 }, (p) => {
    const h = Math.max(1, p.height!);
    return divider(h, `${f(h)}Q600 ${f(-h)} 1200 ${f(h)}`);
  }),
  define("slant-divider", "Slant divider", ["section", "diagonal"], { height: 80 }, (p) => {
    const h = Math.max(1, p.height!);
    return divider(h, `${f(h)}L1200 0`);
  }),
  define(
    "zigzag-divider",
    "Zigzag divider",
    ["section", "teeth"],
    { height: 40, teeth: 24 },
    (p) => {
      const h = Math.max(1, p.height!);
      const count = clampInt(p.teeth!, 2, 200);
      let d = f(h);
      for (let i = 0; i < count; i++) {
        d += `L${f((i + 0.5) * (1200 / count))} 0L${f((i + 1) * (1200 / count))} ${f(h)}`;
      }
      return divider(h, d);
    },
  ),
  define("line", "Line", ["rule", "stroke"], { length: 160 }, (p) => ({
    width: p.length!,
    height: 8,
    line: true,
    parts: [`M2 4L${f(Math.max(2, p.length! - 2))} 4`],
  })),
  define("squiggle", "Squiggle", ["underline", "wavy"], {}, () => ({
    width: 160,
    height: 24,
    line: true,
    parts: ["M3 12Q22 -4 41 12T79 12T117 12T157 12"],
  })),
];

export const getShape = (id: string): ShapeDefinition | undefined =>
  SHAPES.find((s) => s.id === id);

export function createShape(
  id: string,
  params?: Record<string, number>,
  options?: ShapeOptions,
): VectorAsset {
  const shape = getShape(id);
  if (!shape) throw new Error(`Unknown shape: ${id}`);
  return shape.create(params, options);
}
