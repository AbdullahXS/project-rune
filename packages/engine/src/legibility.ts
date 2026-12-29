/** What is painted where, and whether words run across drawings or pictures that are not their ground. */
import type { RuneDocument, VectorAsset, VectorNode } from "@rune/document";
import { IDENTITY, type Matrix, matrixOf, multiply } from "@rune/graphics";
import { contrastRatio } from "@rune/presets";
import { type Box, colorOf, inkColor, type Measured, textMetrics, textWidth } from "./measure.ts";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Point = [number, number];

/** Points along a path's outline; curves and arcs are sampled. */
function outline(d: string): Point[] {
  const points: Point[] = [];
  let x = 0;
  let y = 0;
  let start: Point = [0, 0];
  const bez = (p: Point[]) => {
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      let q = p;
      while (q.length > 1) {
        q = q
          .slice(1)
          .map((b, k) => [q[k]![0] + (b[0] - q[k]![0]) * t, q[k]![1] + (b[1] - q[k]![1]) * t]);
      }
      points.push(q[0]!);
    }
  };
  const line = (tx: number, ty: number) => {
    for (let i = 1; i <= 8; i++) points.push([x + ((tx - x) * i) / 8, y + ((ty - y) * i) / 8]);
    x = tx;
    y = ty;
  };
  for (const [, command = "", rest = ""] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const n = (rest.match(/-?(\d*\.)?\d+(e-?\d+)?/g) ?? []).map(Number);
    const c = command.toUpperCase();
    const rel = command !== c;
    const take = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }[c] ?? 0;
    if (c === "Z") {
      line(start[0], start[1]);
      continue;
    }
    for (let i = 0; take > 0 && i + take <= n.length; i += take) {
      const v = n.slice(i, i + take);
      const ox = rel ? x : 0;
      const oy = rel ? y : 0;
      if (c === "M" && i === 0) {
        x = ox + v[0]!;
        y = oy + v[1]!;
        start = [x, y];
        points.push([x, y]);
      } else if (c === "M" || c === "L" || c === "T") line(ox + v[0]!, oy + v[1]!);
      else if (c === "H") line(ox + v[0]!, y);
      else if (c === "V") line(x, oy + v[0]!);
      else if (c === "A")
        arc(points, [x, y], v, [ox + v[5]!, oy + v[6]!]), (x = ox + v[5]!), (y = oy + v[6]!);
      else {
        const p: Point[] = [[x, y]];
        for (let k = 0; k < v.length; k += 2) p.push([ox + v[k]!, oy + v[k + 1]!]);
        bez(p);
        [x, y] = p.at(-1)!;
      }
    }
  }
  return points;
}

/** Samples an SVG arc (the specification's endpoint to centre conversion, circles and ellipses). */
function arc(out: Point[], [x1, y1]: Point, v: number[], [x2, y2]: Point) {
  let [rx = 0, ry = 0] = [Math.abs(v[0]!), Math.abs(v[1]!)];
  const [, , phi = 0, large = 0, sweep = 0] = v;
  if (!rx || !ry) return void out.push([x2, y2]);
  const a = (phi * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const px = cos * dx + sin * dy;
  const py = -sin * dx + cos * dy;
  const grow = (px * px) / (rx * rx) + (py * py) / (ry * ry);
  if (grow > 1) {
    rx *= Math.sqrt(grow);
    ry *= Math.sqrt(grow);
  }
  const num = rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px;
  const den = rx * rx * py * py + ry * ry * px * px;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den || 0));
  const cx = (k * rx * py) / ry;
  const cy = (-k * ry * px) / rx;
  const ox = cos * cx - sin * cy + (x1 + x2) / 2;
  const oy = sin * cx + cos * cy + (y1 + y2) / 2;
  const from = Math.atan2((py - cy) / ry, (px - cx) / rx);
  let span = Math.atan2((-py - cy) / ry, (-px - cx) / rx) - from;
  if (sweep && span < 0) span += Math.PI * 2;
  if (!sweep && span > 0) span -= Math.PI * 2;
  for (let i = 1; i <= 24; i++) {
    const t = from + (span * i) / 24;
    out.push([
      ox + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin,
      oy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos,
    ]);
  }
}

interface Shape {
  points: Point[];
  area: Rect;
}

/** Outlines already sampled. A part that is frozen, as in every stored document, never changes. */
const sampled = new WeakMap<VectorNode, Shape | null>();

function shape(node: VectorNode): Shape | null {
  const known = sampled.get(node);
  if (known !== undefined) return known;
  const made = sampleShape(node);
  if (Object.isFrozen(node)) sampled.set(node, made);
  return made;
}

function sampleShape(node: VectorNode): Shape | null {
  let points: Point[] = [];
  if (node.type === "rect") {
    const { x, y, width: w, height: h } = node;
    points = outline(`M${x} ${y}H${x + w}V${y + h}H${x}Z`);
  } else if (node.type === "ellipse") {
    for (let i = 0; i < 48; i++) {
      const t = (i / 48) * Math.PI * 2;
      points.push([node.cx + node.rx * Math.cos(t), node.cy + node.ry * Math.sin(t)]);
    }
  } else if (node.type === "line") points = outline(`M${node.x1} ${node.y1}L${node.x2} ${node.y2}`);
  else if (node.type === "path") points = outline(node.d);
  return points.length ? { points, area: bounds(points) } : null;
}

function bounds(points: readonly Point[]): Rect {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** A shape where its own and its groups' moves, turns and sizes put it. */
function moved(s: Shape, m: Matrix): Shape {
  if (m === IDENTITY) return s;
  const points = s.points.map(
    ([x, y]): Point => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]],
  );
  return { points, area: bounds(points) };
}

/** What a drawing shows, each part with everything that moves it; hidden parts are left out. */
function placedParts(asset: VectorAsset): [VectorNode, Matrix][] {
  const out: [VectorNode, Matrix][] = [];
  const visit = (id: string, parent: Matrix, depth: number) => {
    const node = asset.nodes[id];
    if (!node || node.hidden || depth > 64) return;
    const m = node.transform ? multiply(parent, matrixOf(node.transform)) : parent;
    if (node.type === "group") for (const child of node.children) visit(child, m, depth + 1);
    else out.push([node, m]);
  };
  for (const id of asset.rootIds) visit(id, IDENTITY, 0);
  return out;
}

const clip = (a: Rect, b: Rect): Rect => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  };
};

interface Painted {
  box: Box;
  index: number;
  colour: string | undefined;
  area: Rect;
  /** A filled outline; absent for pictures, which fill their box. */
  polygon?: Point[];
  /** Present for strokes, which paint only along their outline. */
  line?: { points: Point[]; width: number };
}

/** Every filled or stroked part of the drawings and pictures on a page, in page coordinates. */
function painted(doc: RuneDocument, m: Measured): Painted[] {
  const out: Painted[] = [];
  m.boxes.forEach((box, index) => {
    const node = box.node;
    if (node.type !== "vector" && node.type !== "image") return;
    if ((box.style.opacity ?? 1) < 0.25) return;
    const asset = node.props.assetId ? doc.assets[node.props.assetId] : undefined;
    if (asset?.kind !== "vector") {
      if (node.type === "image" && asset) out.push({ box, index, colour: undefined, area: box });
      return;
    }
    const [vx, vy, vw, vh] = asset.viewBox;
    // Drawings keep their proportions and sit in the middle of their box.
    const scale = Math.min(box.width / vw, box.height / vh);
    const dx = box.x + (box.width - vw * scale) / 2 - vx * scale;
    const dy = box.y + (box.height - vh * scale) / 2 - vy * scale;
    for (const [part, matrix] of placedParts(asset)) {
      // Faint washes and hairlines are texture, not something words collide with.
      const opacity = part.opacity ?? 1;
      if (opacity < 0.25) continue;
      const own = shape(part);
      if (!own) continue;
      const s = moved(own, matrix);
      // A drawing shows only what falls inside its box.
      const area = clip(
        {
          x: s.area.x * scale + dx,
          y: s.area.y * scale + dy,
          width: s.area.width * scale,
          height: s.area.height * scale,
        },
        box,
      );
      const fill = part.fill && part.fill !== "none" ? colorOf(doc, part.fill) : undefined;
      if (fill) {
        const polygon = s.points.map(([px, py]): Point => [px * scale + dx, py * scale + dy]);
        out.push({ box, index, colour: fill, area, polygon });
      }
      const stroke = part.stroke && part.stroke !== "none" ? colorOf(doc, part.stroke) : undefined;
      if (stroke && opacity >= 0.6) {
        out.push({
          box,
          index,
          colour: stroke,
          area,
          line: {
            points: s.points
              .map(([px, py]): Point => [px * scale + dx, py * scale + dy])
              .filter(
                ([px, py]) =>
                  px >= box.x && px <= box.x + box.width && py >= box.y && py <= box.y + box.height,
              ),
            width:
              (part.strokeWidth ?? 1) *
              scale *
              Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2])),
          },
        });
      }
    }
  });
  return out;
}

/** Where the letters actually are, line by line: often far less than the text's box. */
export function inkOf(doc: RuneDocument, box: Box): Rect[] {
  const text = box.text!;
  const m = textMetrics(doc, box.node, box.style);
  const lines: number[] = [];
  const space = textWidth(" ", m);
  for (const paragraph of text.content.split("\n")) {
    let used = 0;
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const w = textWidth(word, m);
      if (used > 0 && !m.nowrap && used + space + w > box.width) {
        lines.push(used);
        used = w;
      } else used += (used > 0 ? space : 0) + w;
    }
    lines.push(used);
  }
  const align = box.node.type === "button" ? "center" : box.style.textAlign;
  const line = m.size * m.lineHeight;
  const top = box.y + Math.max(0, (box.height - line * lines.length) / 2);
  // Cap height to baseline, not the whole line box.
  const cap = m.size * 0.72;
  return lines.map((natural, i) => {
    const width = Math.min(box.width, natural);
    const spare = box.width - width;
    return {
      x: box.x + (align === "center" ? spare / 2 : align === "right" ? spare : 0),
      y: top + i * line + (line - cap) / 2,
      width,
      height: cap,
    };
  });
}

export interface Crossing {
  box: Box;
  /** 1 when the paint behind also takes away contrast, less when only untidy. */
  severity: number;
}

const contains = (a: Rect, b: Rect) =>
  a.x <= b.x + 1 &&
  a.y <= b.y + 1 &&
  a.x + a.width >= b.x + b.width - 1 &&
  a.y + a.height >= b.y + b.height - 1;

/** Whether two areas come within `reach` of each other. */
const near = (a: Rect, b: Rect, reach: number) =>
  a.x <= b.x + b.width + reach &&
  b.x <= a.x + a.width + reach &&
  a.y <= b.y + b.height + reach &&
  b.y <= a.y + a.height + reach;

const COLUMNS = 24;
const ROWS = 4;

const samples = (r: Rect): Point[] =>
  Array.from({ length: COLUMNS * ROWS }, (_, i) => [
    r.x + (r.width * (i % COLUMNS)) / (COLUMNS - 1),
    r.y + (r.height * Math.floor(i / COLUMNS)) / (ROWS - 1),
  ]);

/** Whether a filled shape paints this point (even-odd rule), inside what its box shows. */
function covers(p: Painted, x: number, y: number): boolean {
  const a = p.area;
  if (x < a.x || x > a.x + a.width || y < a.y || y > a.y + a.height) return false;
  if (!p.polygon) return true;
  let inside = false;
  for (let i = 0, j = p.polygon.length - 1; i < p.polygon.length; j = i++) {
    const [xi, yi] = p.polygon[i]!;
    const [xj, yj] = p.polygon[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Words lying across something painted. A shape or picture that holds all of the words is their
 * ground, judged by contrast alone; one that only catches part of them is in the way.
 */
export function crossings(doc: RuneDocument, m: Measured): Crossing[] {
  const paints = painted(doc, m);
  const found: Crossing[] = [];
  const opaque = m.boxes
    .map((b, index) => ({ b, index }))
    .filter(
      ({ b }) =>
        (b.style.opacity ?? 1) > 0.9 && colorOf(doc, b.style.backgroundColor) !== undefined,
    );
  /** Whether an opaque block painted in between covers the letters' surroundings. */
  const hidden = (from: number, to: number, ink: Rect) =>
    opaque.some(({ b, index }) => index > from && index < to && contains(b, ink));
  m.boxes.forEach((box, index) => {
    // A button or a filled label brings its own ground.
    if (!box.text?.content.trim() || box.node.type === "button") return;
    for (let at = box.parent; at >= 0; at = m.boxes[at]!.parent) {
      const p = m.boxes[at]!;
      if (
        colorOf(doc, p.style.backgroundColor) &&
        p.width < m.width * 0.9 &&
        p.height < box.height * 4
      )
        return;
    }
    // Letters need a little air: a shape that only just touches them is already in the way.
    const air = box.text.size * 0.14;
    const inks = inkOf(doc, box).map((r) => ({
      x: r.x - air,
      y: r.y - air,
      width: r.width + 2 * air,
      height: r.height + 2 * air,
    }));
    const colour = inkColor(doc, m, box);
    let severity = 0;
    for (const ink of inks) {
      for (const p of paints) {
        // First of all the cheap question: a calendar has hundreds of words and hundreds of shapes.
        if (!near(p.area, ink, p.line ? p.line.width / 2 : 0)) continue;
        if (p.index < index && hidden(p.index, index, ink)) continue;
        let hit = false;
        if (p.line) {
          const reach = p.line.width / 2;
          hit = p.line.points.some(
            ([x, y]) =>
              x > ink.x - reach &&
              x < ink.x + ink.width + reach &&
              y > ink.y - reach &&
              y < ink.y + ink.height + reach,
          );
        } else {
          const sample = samples(ink).filter(([x, y]) => covers(p, x, y));
          // Wholly inside and painted first: that is the ground, judged by contrast instead.
          hit = sample.length > 0 && !(p.index < index && sample.length === COLUMNS * ROWS);
        }
        if (hit) {
          const faint = !p.colour || contrastRatio(colour, p.colour) < 3;
          severity = Math.max(severity, faint ? 1 : 0.6);
        }
      }
    }
    if (severity) found.push({ box, severity });
  });
  return found;
}
