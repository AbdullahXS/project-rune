/** A net with its lines, as an asset with one named layer for each kind of line. */
import {
  createId,
  type IdFactory,
  type Recipe,
  type VectorAsset,
  type VectorNode,
} from "@rune/document";
import { areaD, EndType, FillRule, inflatePathsD, JoinType, unionD } from "clipper2-ts";
import {
  BLEED,
  BOARD,
  type Kind,
  kindOf,
  type Net,
  type Panel,
  type Size,
  type Values,
} from "./kinds.ts";
import {
  flat,
  type Line,
  n,
  type Piece,
  type Point,
  pieces,
  rect,
  strokes,
  without,
} from "./shape.ts";

export const VERSION = 1;
export const PREFIX = "dieline-";
/** Page pixels in a millimetre, at 96 in an inch. */
export const PX = 96 / 25.4;

export interface Dieline {
  kind: Kind;
  values: Values;
  net: Net;
  board: number;
  bleed: number;
  /** Everything with the bleed around it: where the artwork of the page begins and ends. */
  frame: { x: number; y: number; width: number; height: number };
  lines: { cut: Piece[]; fold: Line[]; bleed: Point[][] };
}

const clamp = (s: Size, v: unknown) =>
  Math.min(s.max, Math.max(s.min, typeof v === "number" && Number.isFinite(v) ? v : s.value));
export const sizesOf = (kind: Kind): Size[] => [...kind.sizes, BOARD, BLEED];

/** Stored values are untrusted: unknown ones go, wrong ones fall back, sizes are kept in range. */
export function valuesOf(kind: Kind, raw: Values = {}): Values {
  const out: Values = {};
  for (const s of sizesOf(kind)) out[s.key] = n(clamp(s, raw[s.key]));
  for (const c of kind.choices) {
    out[c.key] = c.options.some(([id]) => id === raw[c.key]) ? (raw[c.key] as string) : c.value;
  }
  return out;
}

export function boundsOf(points: readonly (readonly [number, number, number?])[]) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** The outline of all panels together. */
export function silhouette(net: Net) {
  const areas = net.panels.map((p) => {
    const ring = flat(p.outline).map(([x, y]) => ({ x, y }));
    // Mirrored panels run the other way round, and would be taken for holes.
    return areaD(ring) < 0 ? ring.reverse() : ring;
  });
  // Panels meet exactly at their creases; a hair more makes them one area.
  const grown = inflatePathsD(areas, 0.005, JoinType.Miter, EndType.Polygon);
  return unionD(grown, FillRule.NonZero, 4);
}

export function dieline(kind: Kind, raw: Values = {}): Dieline {
  const values = valuesOf(kind, raw);
  const [board, bleed] = [values.board as number, values.bleed as number];
  const net = kind.build({
    size: (key) => values[key] as number,
    choice: (key) => values[key] as string,
    t: board,
  });
  const fold = net.panels.flatMap((p) => (p.hinge && p.angle !== 0 ? [p.hinge] : []));
  // Creases are not cut, and an edge two panels share is cut once. No crease: nothing at all.
  const joined = net.panels.flatMap((p) => (p.hinge ? [p.hinge] : []));
  const done: Line[] = [...joined];
  const cut: Piece[] = [];
  for (const outline of net.panels.flatMap((p) => [p.outline, ...(p.holes ?? [])])) {
    for (const piece of pieces(outline)) {
      if (piece.arc) cut.push(piece);
      else {
        const left = without([piece.a, piece.b], done);
        for (const [a, b] of left) cut.push({ a, b });
        done.push(...left);
      }
    }
  }
  const whole = silhouette(net);
  const grown =
    bleed > 0 ? inflatePathsD(whole, bleed, JoinType.Miter, EndType.Polygon, 2, 4) : whole;
  const outline = unionD(grown, FillRule.NonZero, 4).map((r) => r.map((p): Point => [p.x, p.y]));
  return {
    kind,
    values,
    net,
    board,
    bleed,
    frame: boundsOf(outline.flat()),
    lines: { cut, fold, bleed: bleed > 0 ? outline : [] },
  };
}

export interface ArtBox {
  panel: Panel;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Room for the artwork of every face: up to its creases, and over its cut edges by the bleed. */
export function artBoxes({ net, bleed }: Dieline): ArtBox[] {
  const hinges = net.panels.flatMap((p) => (p.hinge ? [p.hinge] : []));
  return net.panels
    .filter((p) => p.use === "face")
    .map((panel) => {
      const { x, y, width, height } = boundsOf(panel.outline);
      const free = (a: Point, b: Point) =>
        without([a, b], hinges).reduce(
          (sum, [p, q]) => sum + Math.hypot(q[0] - p[0], q[1] - p[1]),
          0,
        ) >
        Math.hypot(b[0] - a[0], b[1] - a[1]) / 2
          ? bleed
          : 0;
      const [r, b] = [x + width, y + height];
      const left = free([x, y], [x, b]);
      const top = free([x, y], [r, y]);
      return {
        panel,
        x: x - left,
        y: y - top,
        width: width + left + free([r, y], [r, b]),
        height: height + top + free([x, b], [r, b]),
      };
    });
}

/** Names of the layers, and of the inks a printer or cutting table looks for. */
export const LAYERS = {
  bleed: { name: "Bleed", spot: "Bleed" },
  glue: { name: "Glue", spot: "Glue" },
  fold: { name: "Fold", spot: "Crease" },
  cut: { name: "Cut", spot: "CutContour" },
} as const;
export type LayerId = keyof typeof LAYERS;
const COLORS = ["#e5007d", "#0072ce", "#00843d", "#d95f00"];

export const recipeOf = (d: Dieline): Recipe => ({
  generator: `${PREFIX}${d.kind.id}`,
  version: VERSION,
  seed: 0,
  settings: { ...d.values },
  colors: COLORS,
});

/** The dieline a recipe stands for, or null when it is something else. */
export function dielineOf(recipe: Recipe | undefined): Dieline | null {
  const kind = recipe?.generator.startsWith(PREFIX)
    ? kindOf(recipe.generator.slice(PREFIX.length))
    : undefined;
  if (!recipe || !kind) return null;
  const values = Object.fromEntries(
    Object.entries(recipe.settings).filter(
      (e): e is [string, string | number] => typeof e[1] !== "boolean",
    ),
  );
  return dieline(kind, values);
}

/** Lines in millimetres; the drawing is as large as `frame`. */
export function dielineAsset(
  d: Dieline,
  hidden: ReadonlySet<LayerId> = new Set(),
  ids: IdFactory = createId,
): VectorAsset {
  const nodes: VectorAsset["nodes"] = {};
  const rootIds: string[] = [];
  const [cut, crease, glue, bleed] = COLORS as [string, string, string, string];
  const { frame } = d;
  const move = ([x, y]: Point): Point => [x - frame.x, y - frame.y];
  const layer = (id: LayerId, shapes: { d: string; look: Partial<VectorNode> }[]) => {
    const real = shapes.filter((s) => s.d);
    if (real.length === 0) return;
    const children = real.map((s) => {
      const key = ids("v");
      nodes[key] = { fill: "none", ...s.look, id: key, type: "path", d: s.d } as VectorNode;
      return key;
    });
    const key = ids("v");
    const { name, spot } = LAYERS[id];
    nodes[key] = {
      id: key,
      type: "group",
      name,
      spot,
      children,
      ...(hidden.has(id) && { hidden: true }),
    };
    rootIds.push(key);
  };
  const ring = (points: readonly Point[]) =>
    `M${points
      .map(move)
      .map(([x, y]) => `${n(x)} ${n(y)}`)
      .join("L")}Z`;
  const line = { strokeWidth: 0.35, strokeLinecap: "butt", strokeLinejoin: "miter" } as const;

  layer("bleed", [
    {
      d: d.lines.bleed.map(ring).join(""),
      look: { ...line, stroke: bleed, strokeDash: [0.6, 1.2] },
    },
  ]);
  layer(
    "glue",
    d.net.panels
      .filter((p) => p.use === "glue")
      .map((p) => ({
        d: ring(flat(p.outline)),
        look: { name: p.name, fill: glue, opacity: 0.25 },
      })),
  );
  layer("fold", [
    {
      d: d.lines.fold
        .map((l) => l.map(move))
        .map(([a, b]) => `M${n(a![0])} ${n(a![1])}L${n(b![0])} ${n(b![1])}`)
        .join(""),
      look: { ...line, stroke: crease, strokeDash: [3, 1.5] },
    },
  ]);
  layer("cut", [
    {
      d: strokes(
        d.lines.cut.map((p) => ({
          a: move(p.a),
          b: move(p.b),
          ...(p.arc && { arc: { ...p.arc, middle: move(p.arc.middle) } }),
        })),
      ),
      look: { ...line, stroke: cut },
    },
  ]);
  return {
    id: ids("a"),
    kind: "vector",
    name: d.kind.label,
    viewBox: [0, 0, n(frame.width), n(frame.height)],
    nodes,
    rootIds,
    origin: "generated",
    recipe: recipeOf(d),
  };
}

/** Which layers of a stored dieline are hidden. */
export function hiddenLayers(asset: VectorAsset): Set<LayerId> {
  const groups = Object.values(asset.nodes);
  return new Set(
    (Object.keys(LAYERS) as LayerId[]).filter((id) =>
      groups.some((g) => g.type === "group" && g.spot === LAYERS[id].spot && g.hidden),
    ),
  );
}

/** What would not work in practice, in words. */
export function checkDieline(d: Dieline): string[] {
  const out: string[] = [];
  const { width, height } = d.frame;
  const boxed = d.net.panels.length > 2;
  const walls = d.net.panels.filter((p) => p.use === "face").map((p) => boundsOf(p.outline));
  const least = Math.min(...walls.flatMap((b) => [b.width, b.height]));
  if (boxed && least < d.board * 6) out.push("The board is too thick to crease panels this small.");
  const glue = d.net.panels.filter((p) => p.use === "glue" && p.angle !== 0);
  if (
    glue.some((p) => Math.min(...[boundsOf(p.outline)].flatMap((b) => [b.width, b.height])) < 8)
  ) {
    out.push("A glue flap under 8 mm hardly holds.");
  }
  if (Math.max(width, height) > 1000 || Math.min(width, height) > 700) {
    out.push("The flat shape is larger than a B1 sheet (1000 × 700 mm).");
  }
  if (d.bleed < 2) out.push("Printers usually ask for 2 to 3 mm of bleed.");
  return out;
}

export { rect };
