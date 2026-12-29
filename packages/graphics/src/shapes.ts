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
  define("squircle", "Squircle", ["app icon", "rounded", "soft square"], {}, () =>
    square("M50 0C88 0 100 12 100 50C100 88 88 100 50 100C12 100 0 88 0 50C0 12 12 0 50 0Z"),
  ),
  define("quarter-circle", "Quarter circle", ["corner", "fan", "bauhaus"], {}, () =>
    square("M0 0A100 100 0 0 1 100 100L0 100Z"),
  ),
  define("leaf", "Leaf", ["petal", "nature", "corner"], {}, () =>
    square("M0 0L50 0A50 50 0 0 1 100 50L100 100L50 100A50 50 0 0 1 0 50Z"),
  ),
  define("lens", "Lens", ["eye", "almond", "vesica"], {}, () => ({
    width: 120,
    height: 60,
    parts: ["M0 30C24 -10 96 -10 120 30C96 70 24 70 0 30Z"],
  })),
  define("egg", "Egg", ["oval", "easter"], {}, () => ({
    width: 80,
    height: 104,
    parts: ["M40 0C64 0 80 38 80 64C80 88 62 104 40 104C18 104 0 88 0 64C0 38 16 0 40 0Z"],
  })),
  define("flower", "Flower", ["petals", "daisy", "nature"], { petals: 8, depth: 24 }, (p) => {
    const n = clampInt(p.petals!, 3, 24);
    const inner = 50 * (1 - Math.min(80, p.depth!) / 100);
    // Every petal is one curve that leaves the valley on one side and comes back on the other.
    const valley = around(n, () => inner, -90 - 180 / n);
    const reach = (50 - inner * 0.25) / 0.75;
    const wide = (Math.PI / n) * 0.9;
    const d = valley
      .map((_, i) => {
        const a = ((-90 + (360 / n) * i) * Math.PI) / 180;
        const to = valley[(i + 1) % n]!;
        const c = [a - wide, a + wide].map((t) => [
          50 + reach * Math.cos(t),
          50 + reach * Math.sin(t),
        ]) as [[number, number], [number, number]];
        return `C${f(c[0][0])} ${f(c[0][1])} ${f(c[1][0])} ${f(c[1][1])} ${f(to.x)} ${f(to.y)}`;
      })
      .join("");
    return square(`M${f(valley[0]!.x)} ${f(valley[0]!.y)}${d}Z`);
  }),
  define("quatrefoil", "Quatrefoil", ["clover", "gothic", "four circles"], {}, () =>
    square("M25 25A25 25 0 0 1 75 25A25 25 0 0 1 75 75A25 25 0 0 1 25 75A25 25 0 0 1 25 25Z"),
  ),
  define("scallop", "Scalloped badge", ["seal", "biscuit", "label"], { scallops: 14 }, (p) => {
    const n = clampInt(p.scallops!, 6, 48);
    // Half circles between the corners of a polygon; the outermost points touch the frame.
    const half = Math.sin(Math.PI / n);
    const r = 50 / (Math.cos(Math.PI / n) + half);
    const corners = around(n, () => r);
    const arcs = corners.map((_, i) => {
      const to = corners[(i + 1) % n]!;
      return `A${f(r * half)} ${f(r * half)} 0 0 1 ${f(to.x)} ${f(to.y)}`;
    });
    return square(`M${f(corners[0]!.x)} ${f(corners[0]!.y)}${arcs.join("")}Z`);
  }),
  define("sparkle", "Sparkle", ["shine", "star", "new", "magic"], { waist: 12 }, (p) => {
    const w = Math.min(40, p.waist!);
    const [a, b] = [f(50 - w), f(50 + w)];
    return square(
      `M50 0Q${b} ${a} 100 50Q${b} ${b} 50 100Q${a} ${b} 0 50Q${a} ${a} 50 0Z`.replaceAll(
        "--",
        "-",
      ),
    );
  }),
  define("asterisk", "Asterisk", ["note", "star", "footnote"], { arms: 6, thickness: 18 }, (p) => {
    const n = clampInt(p.arms!, 3, 16);
    const t = Math.min(40, Math.max(1, p.thickness!)) / 2;
    // Where two neighbouring arms meet, so that the whole star is one outline.
    const meet = t / Math.sin(Math.PI / n);
    const points = Array.from({ length: n }, (_, i): Point[] => {
      const a = ((-90 + (360 / n) * i) * Math.PI) / 180;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const b = a + Math.PI / n;
      const end = Math.sqrt(2500 - t * t);
      return [
        { x: 50 + end * c + t * s, y: 50 + end * s - t * c },
        { x: 50 + end * c - t * s, y: 50 + end * s + t * c },
        { x: 50 + meet * Math.cos(b), y: 50 + meet * Math.sin(b) },
      ];
    }).flat();
    return square(poly(points));
  }),
  define("crescent", "Crescent", ["moon", "night"], {}, () => ({
    width: 84,
    height: 100,
    parts: ["M84 87A50 50 0 1 1 84 13A42 42 0 1 0 84 87Z"],
  })),
  define("sun", "Sun", ["day", "weather", "rays"], { rays: 12 }, (p) => {
    const n = clampInt(p.rays!, 4, 36);
    const half = Math.min(9, 130 / n);
    const turn = (deg: number, r: number): Point => {
      const a = ((deg - 90) * Math.PI) / 180;
      return { x: 50 + r * Math.cos(a), y: 50 + r * Math.sin(a) };
    };
    return square(
      { type: "ellipse", cx: 50, cy: 50, rx: 26, ry: 26 },
      Array.from({ length: n }, (_, i) => {
        const a = (360 / n) * i;
        return poly([turn(a - half, 32), turn(a, 50), turn(a + half, 32)]);
      }).join(""),
    );
  }),
  define("bolt", "Bolt", ["lightning", "energy", "fast", "power"], {}, () => ({
    width: 70,
    height: 110,
    parts: ["M44 0L0 62L30 62L20 110L70 42L38 42Z"],
  })),
  define("flame", "Flame", ["fire", "hot", "popular"], {}, () => ({
    width: 80,
    height: 110,
    parts: [
      "M44 0C50 26 80 42 80 72C80 95 62 110 40 110C18 110 0 95 0 72C0 54 12 42 18 28C24 36 28 42 29 50C42 38 48 20 44 0Z",
    ],
  })),
  define("gear", "Gear", ["cog", "settings", "machine"], { teeth: 10, hole: 34 }, (p) => {
    const n = clampInt(p.teeth!, 5, 40);
    const step = 360 / n;
    const at = (deg: number, r: number): Point => {
      const a = ((deg - 90) * Math.PI) / 180;
      return { x: 50 + r * Math.cos(a), y: 50 + r * Math.sin(a) };
    };
    const rim = Array.from({ length: n }, (_, i) => [
      at(step * (i - 0.29), 40),
      at(step * (i - 0.19), 50),
      at(step * (i + 0.19), 50),
      at(step * (i + 0.29), 40),
    ]).flat();
    const r = f(Math.min(70, p.hole!) / 2);
    const hole =
      Number(r) > 0
        ? `M50 ${f(50 - Number(r))}A${r} ${r} 0 1 0 50 ${f(50 + Number(r))}A${r} ${r} 0 1 0 50 ${f(50 - Number(r))}Z`
        : "";
    return square(`${poly(rim)}${hole}`);
  }),
  define("ticket", "Ticket", ["coupon", "voucher", "event"], { notch: 12 }, (p) => {
    const r = f(Math.min(40, Math.max(1, p.notch!)));
    const [a, b] = [f(45 - Number(r)), f(45 + Number(r))];
    return {
      width: 180,
      height: 90,
      parts: [
        `M0 0L180 0L180 ${a}A${r} ${r} 0 0 0 180 ${b}L180 90L0 90L0 ${b}A${r} ${r} 0 0 0 0 ${a}Z`,
      ],
    };
  }),
  define("tag", "Price tag", ["label", "sale", "price"], {}, () => ({
    width: 150,
    height: 76,
    parts: [
      "M36 0L140 0Q150 0 150 10L150 66Q150 76 140 76L36 76Q31 76 28 72L2 43Q-2 38 2 33L28 4Q31 0 36 0ZM36 30A8 8 0 1 0 36 46A8 8 0 1 0 36 30Z",
    ],
  })),
  define("banner", "Ribbon", ["banner", "award", "title"], { fold: 18 }, (p) => {
    const k = Math.min(40, Math.max(4, p.fold!));
    return {
      width: 240,
      height: 64,
      parts: [
        `M0 14L${f(k * 2)} 14L${f(k * 2)} 64L0 64L${f(k * 0.8)} 39ZM240 14L${f(240 - k * 2)} 14L${f(240 - k * 2)} 64L240 64L${f(240 - k * 0.8)} 39Z`,
        `M${f(k * 1.2)} 0L${f(240 - k * 1.2)} 0L${f(240 - k * 1.2)} 50L${f(k * 1.2)} 50Z`,
      ],
    };
  }),
  define("bookmark", "Bookmark", ["ribbon", "save", "flag"], {}, () => ({
    width: 60,
    height: 100,
    parts: ["M0 0L60 0L60 100L30 74L0 100Z"],
  })),
  define("pennant", "Pennant", ["flag", "team", "celebration"], {}, () => ({
    width: 150,
    height: 80,
    parts: ["M0 0L150 40L0 80Z"],
  })),
  define("pin", "Map pin", ["place", "location", "address"], {}, () => ({
    width: 76,
    height: 104,
    parts: [
      "M38 0A38 38 0 0 1 76 38C76 64 50 84 38 104C26 84 0 64 0 38A38 38 0 0 1 38 0ZM38 24A14 14 0 1 0 38 52A14 14 0 1 0 38 24Z",
    ],
  })),
  define("sheet", "Folded sheet", ["page", "file", "document", "note"], { fold: 24 }, (p) => {
    const k = Math.min(60, Math.max(4, p.fold!));
    return {
      width: 90,
      height: 116,
      parts: [
        `M0 0L${f(90 - k)} 0L${f(90 - k)} ${f(k)}L90 ${f(k)}L90 116L0 116Z`,
        `M${f(90 - k + 3)} 0L90 ${f(k - 3)}L${f(90 - k + 3)} ${f(k - 3)}Z`,
      ],
    };
  }),
  define("cross", "Cross", ["x", "close", "wrong", "no"], { thickness: 26 }, (p) => {
    const t = Math.min(70, Math.max(2, p.thickness!)) / Math.SQRT2;
    const b = f(100 - t);
    const [m, n] = [f(50 - t), f(50 + t)];
    const k = f(t);
    return square(
      `M${k} 0L50 ${m}L${b} 0L100 ${k}L${n} 50L100 ${b}L${b} 100L50 ${n}L${k} 100L0 ${b}L${m} 50L0 ${k}Z`,
    );
  }),
  define("tick", "Tick", ["check", "done", "yes", "right"], {}, () => ({
    width: 110,
    height: 84,
    parts: ["M0 46L16 30L41 55L94 0L110 16L41 84Z"],
  })),
  define("house", "House", ["home", "property", "building"], {}, () => ({
    width: 100,
    height: 96,
    parts: ["M50 0L100 42L88 42L88 96L60 96L60 62L40 62L40 96L12 96L12 42L0 42Z"],
  })),
  define("crown", "Crown", ["king", "premium", "winner"], {}, () => ({
    width: 120,
    height: 84,
    parts: ["M10 84L0 16L32 44L60 0L88 44L120 16L110 84Z"],
  })),
  define("stairs", "Stairs", ["steps", "growth", "levels"], { steps: 5 }, (p) => {
    const n = clampInt(p.steps!, 2, 20);
    let d = "M0 100";
    for (let i = 0; i < n; i++)
      d += `L${f((100 / n) * i)} ${f(100 - (100 / n) * (i + 1))}L${f((100 / n) * (i + 1))} ${f(100 - (100 / n) * (i + 1))}`;
    return square(`${d}L100 100Z`);
  }),
  define("turn-arrow", "Turning arrow", ["back", "return", "undo", "curve"], {}, () => ({
    width: 110,
    height: 90,
    parts: [
      "M36 0L36 22L68 22A34 34 0 0 1 68 90L30 90L30 70L68 70A14 14 0 0 0 68 42L36 42L36 64L0 32Z",
    ],
  })),
  define("thought-bubble", "Thought bubble", ["idea", "think", "comic"], {}, () => ({
    width: 130,
    height: 110,
    parts: [
      "M34 80C16 80 2 69 2 54C2 40 13 31 26 30C29 13 45 2 64 2C82 2 96 13 101 29C115 31 127 41 127 55C127 69 114 80 98 80Z",
      { type: "ellipse", cx: 33, cy: 91, rx: 9, ry: 7 },
      { type: "ellipse", cx: 17, cy: 103, rx: 5, ry: 4 },
    ],
  })),
  define("rings", "Rings", ["target", "ripples", "radar"], { count: 4, thickness: 50 }, (p) => {
    const n = clampInt(p.count!, 2, 12);
    const step = 50 / n;
    const t = step * (Math.min(90, Math.max(5, p.thickness!)) / 100);
    return square(
      ...Array.from({ length: n }, (_, i): LiveShape => {
        const r = step * (i + 1);
        return {
          kind: "ellipse",
          x: 50 - r,
          y: 50 - r,
          width: r * 2,
          height: r * 2,
          start: 0,
          sweep: 360,
          inner: (r - t) / r,
        };
      }),
    );
  }),
  define(
    "dot-grid",
    "Field of dots",
    ["pattern", "halftone", "grid"],
    { columns: 6, fade: 60 },
    (p) => {
      const n = clampInt(p.columns!, 2, 16);
      const step = 100 / n;
      const fade = Math.min(100, p.fade!) / 100;
      return square(
        ...Array.from({ length: n * n }, (_, i): Primitive => {
          const [x, y] = [i % n, Math.floor(i / n)];
          const r = step * 0.42 * (1 - (fade * (x + y)) / (2 * n - 2));
          return { type: "ellipse", cx: (x + 0.5) * step, cy: (y + 0.5) * step, rx: r, ry: r };
        }).filter((dot) => dot.type === "ellipse" && dot.rx > 0.2),
      );
    },
  ),
  define(
    "hills-divider",
    "Hills divider",
    ["section", "landscape", "layers"],
    { height: 160 },
    (p) => {
      const h = Math.max(1, p.height!);
      const y = (n: number) => f(h * n);
      return divider(
        h,
        `${y(0.55)}C140 ${y(0.1)} 300 ${y(0.05)} 460 ${y(0.5)}C600 ${y(0.9)} 700 ${y(0.35)} 860 ${y(0.3)}C1000 ${y(0.25)} 1080 ${y(0.7)} 1200 ${y(0.6)}`,
      );
    },
  ),
  define(
    "torn-divider",
    "Torn paper divider",
    ["section", "rip", "edge", "collage"],
    { height: 40, seed: 3 },
    (p) => {
      const h = Math.max(1, p.height!);
      let state = (Math.round(p.seed!) * 2654435761) >>> 0 || 1;
      const random = () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      let y = 0.5;
      let d = f(h * y);
      for (let x = 0; x < 1200; ) {
        x = Math.min(1200, x + 5 + random() * 16);
        y = Math.max(0.05, Math.min(0.9, y + (random() - 0.5) * 0.34 + (0.45 - y) * 0.12));
        d += `L${f(x)} ${f(h * y)}`;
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
  define("spiral", "Spiral", ["swirl", "coil", "snail"], { turns: 3 }, (p) => {
    const turns = Math.min(10, Math.max(0.5, p.turns!));
    const n = Math.ceil(turns * 16);
    const at = (i: number): Point => {
      const a = (i / n) * turns * Math.PI * 2 - Math.PI / 2;
      const r = 2 + (45 * i) / n;
      return { x: 50 + r * Math.cos(a), y: 50 + r * Math.sin(a) };
    };
    let d = `M${f(at(0).x)} ${f(at(0).y)}`;
    for (let i = 0; i < n; i++) {
      const [a, b, c, e] = [at(Math.max(0, i - 1)), at(i), at(i + 1), at(Math.min(n, i + 2))];
      d += `C${f(b.x + (c.x - a.x) / 6)} ${f(b.y + (c.y - a.y) / 6)} ${f(c.x - (e.x - b.x) / 6)} ${f(c.y - (e.y - b.y) / 6)} ${f(c.x)} ${f(c.y)}`;
    }
    return { width: 100, height: 100, line: true, parts: [d] };
  }),
  define("brackets", "Brackets", ["frame", "quote", "code"], { width: 160, height: 100 }, (p) => {
    const [w, h] = [Math.max(40, p.width!), Math.max(20, p.height!)];
    const arm = Math.min(w / 4, 20);
    return {
      width: w,
      height: h,
      line: true,
      parts: [
        `M${f(arm)} 3L3 3L3 ${f(h - 3)}L${f(arm)} ${f(h - 3)}`,
        `M${f(w - arm)} 3L${f(w - 3)} 3L${f(w - 3)} ${f(h - 3)}L${f(w - arm)} ${f(h - 3)}`,
      ],
    };
  }),
  define("brace", "Curly brace", ["group", "bracket", "summary"], {}, () => ({
    width: 30,
    height: 140,
    line: true,
    parts: [
      "M3 3C17 3 15 16 15 34L15 48C15 62 18 70 27 70C18 70 15 78 15 92L15 106C15 124 17 137 3 137",
    ],
  })),
  define("hand-circle", "Circle by hand", ["highlight", "mark", "drawn", "around"], {}, () => ({
    width: 180,
    height: 90,
    line: true,
    parts: [
      "M118 9C70 -2 8 12 4 44C0 76 62 88 104 84C146 80 178 66 176 40C174 14 122 4 74 10C62 12 52 15 44 20",
    ],
  })),
  define(
    "hand-underline",
    "Underline by hand",
    ["highlight", "mark", "drawn", "swoosh"],
    {},
    () => ({
      width: 200,
      height: 26,
      line: true,
      parts: ["M4 12C60 5 130 3 196 6C140 9 92 14 58 22C94 18 124 17 152 19"],
    }),
  ),
  define("hand-arrow", "Arrow by hand", ["pointer", "drawn", "note", "curve"], {}, () => ({
    width: 120,
    height: 90,
    line: true,
    parts: ["M5 10C12 52 48 76 110 66", "M88 48L112 66L92 86"],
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
