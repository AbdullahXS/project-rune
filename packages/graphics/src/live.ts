/**
 * Shapes that remember the numbers they were drawn from. The path data is always the finished
 * outline, so nothing that reads a path has to know about them.
 */
import type { LiveShape, VectorNode } from "@rune/document";
import { toPathNode } from "./geometry.ts";
import type { Point } from "./matrix.ts";
import { type Segment, serializePath } from "./path.ts";

export type LiveKind = LiveShape["kind"];
export type LiveOf<K extends LiveKind> = Extract<LiveShape, { kind: K }>;

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/**
 * A closed polygon with softened corners. `cut` is how far from each corner the rounding starts;
 * it is limited to half of the shorter side, so neighbouring corners never overlap.
 */
export function roundedPolygon(points: readonly Point[], cut: (i: number) => number): Segment[] {
  const n = points.length;
  const out: Segment[] = [];
  const put = (p: Point) => out.push({ type: out.length === 0 ? "M" : "L", x: p.x, y: p.y });
  points.forEach((p, i) => {
    const a = points[(i + n - 1) % n] as Point;
    const b = points[(i + 1) % n] as Point;
    const la = Math.hypot(a.x - p.x, a.y - p.y);
    const lb = Math.hypot(b.x - p.x, b.y - p.y);
    const d = clamp(cut(i), 0, Math.min(la, lb) / 2);
    if (d < 1e-6) {
      put(p);
      return;
    }
    const u = { x: (a.x - p.x) / la, y: (a.y - p.y) / la };
    const v = { x: (b.x - p.x) / lb, y: (b.y - p.y) / lb };
    const angle = Math.acos(clamp(u.x * v.x + u.y * v.y, -1, 1));
    if (angle > Math.PI - 1e-4) {
      put(p);
      return;
    }
    put({ x: p.x + u.x * d, y: p.y + u.y * d });
    const r = d * Math.tan(angle / 2);
    out.push({
      type: "A",
      rx: r,
      ry: r,
      rotation: 0,
      largeArc: false,
      // The corner turns the way the outline turns there.
      sweep: u.x * v.y - u.y * v.x < 0,
      x: p.x + v.x * d,
      y: p.y + v.y * d,
    });
  });
  out.push({ type: "Z" });
  return out;
}

function spokes(live: LiveShape, count: number, reach: (i: number) => number): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / count;
    return {
      x: live.x + (live.width / 2) * (1 + reach(i) * Math.cos(a)),
      y: live.y + (live.height / 2) * (1 + reach(i) * Math.sin(a)),
    };
  });
}

/** Rounding as a share of what fits: 0 is sharp, 1 leaves no straight side. */
function softened(points: Point[], round: number): Segment[] {
  const n = points.length;
  const side = (i: number) => {
    const a = points[i % n] as Point;
    const b = points[(i + 1) % n] as Point;
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  return roundedPolygon(points, (i) => (round * Math.min(side(i), side(i + n - 1))) / 2);
}

function rectSegments(live: LiveOf<"rect">): Segment[] {
  const { x, y, width: w, height: h } = live;
  const c = live.corners;
  // As in CSS: corners that do not fit on a side shrink together.
  const k = Math.min(
    1,
    ...(
      [
        [w, c[0] + c[1]],
        [w, c[2] + c[3]],
        [h, c[1] + c[2]],
        [h, c[3] + c[0]],
      ] as const
    ).map(([side, sum]) => (sum > 0 ? side / sum : 1)),
  );
  const [tl, tr, br, bl] = c.map((r) => r * k) as [number, number, number, number];
  const out: Segment[] = [{ type: "M", x: x + tl, y }];
  const corner = (r: number, fx: number, fy: number, tx: number, ty: number) => {
    out.push({ type: "L", x: fx, y: fy });
    if (r <= 0) return;
    if (live.corner === "cut") out.push({ type: "L", x: tx, y: ty });
    else {
      const sweep = live.corner !== "scoop";
      out.push({ type: "A", rx: r, ry: r, rotation: 0, largeArc: false, sweep, x: tx, y: ty });
    }
  };
  corner(tr, x + w - tr, y, x + w, y + tr);
  corner(br, x + w, y + h - br, x + w - br, y + h);
  corner(bl, x + bl, y + h, x, y + h - bl);
  corner(tl, x, y + tl, x + tl, y);
  // The last corner ends on the start point; a sharp one needs no line back to itself.
  if (tl <= 0) out.pop();
  out.push({ type: "Z" });
  return out;
}

function ellipseSegments(live: LiveOf<"ellipse">): Segment[] {
  const rx = live.width / 2;
  const ry = live.height / 2;
  const cx = live.x + rx;
  const cy = live.y + ry;
  const inner = clamp(live.inner, 0, 0.995);
  const at = (degrees: number, k = 1): Point => {
    const a = ((degrees - 90) * Math.PI) / 180;
    return { x: cx + rx * k * Math.cos(a), y: cy + ry * k * Math.sin(a) };
  };
  const arcs = (from: number, sweep: number, k: number): Segment[] => {
    // Two halves, because one arc cannot describe a whole turn.
    const half = sweep / 2;
    return [1, 2].map((i) => ({
      type: "A" as const,
      rx: rx * k,
      ry: ry * k,
      rotation: 0,
      largeArc: false,
      sweep: sweep > 0,
      ...at(from + half * i, k),
    }));
  };
  const sweep = clamp(live.sweep, -360, 360);
  if (Math.abs(sweep) >= 359.999) {
    const ring = (k: number, direction: number): Segment[] => [
      { type: "M", ...at(live.start, k) },
      ...arcs(live.start, direction, k),
      { type: "Z" },
    ];
    // The hole runs the other way round, so the default fill rule leaves it open.
    return inner > 0 ? [...ring(1, 360), ...ring(inner, -360)] : ring(1, 360);
  }
  const end = live.start + sweep;
  return [
    ...(inner > 0
      ? [{ type: "M" as const, ...at(live.start) }]
      : [
          { type: "M" as const, x: cx, y: cy },
          { type: "L" as const, ...at(live.start) },
        ]),
    ...arcs(live.start, sweep || 0.001, 1),
    ...(inner > 0
      ? [{ type: "L" as const, ...at(end, inner) }, ...arcs(end, -(sweep || 0.001), inner)]
      : []),
    { type: "Z" },
  ];
}

function arrowSegments(live: LiveOf<"arrow">): Segment[] {
  const { x, y, width: w, height: h } = live;
  const head = Math.min(w * live.head, live.double ? w / 2 : w);
  const top = y + (h * (1 - live.thickness)) / 2;
  const bottom = y + h - (top - y);
  const mid = y + h / 2;
  const right: [number, number][] = [
    [x + w - head, top],
    [x + w - head, y],
    [x + w, mid],
    [x + w - head, y + h],
    [x + w - head, bottom],
  ];
  const left: [number, number][] = live.double
    ? [
        [x + head, bottom],
        [x + head, y + h],
        [x, mid],
        [x + head, y],
        [x + head, top],
      ]
    : [
        [x, bottom],
        [x, top],
      ];
  return [
    ...[...right, ...left].map(
      ([px, py], i): Segment => ({ type: i === 0 ? "M" : "L", x: px, y: py }),
    ),
    { type: "Z" },
  ];
}

function bubbleSegments(live: LiveOf<"bubble">): Segment[] {
  const { side } = live;
  const flat = side === "top" || side === "bottom";
  const tail = clamp(live.tail, 0, 0.6) * (flat ? live.height : live.width);
  const x = live.x + (side === "left" ? tail : 0);
  const y = live.y + (side === "top" ? tail : 0);
  const w = live.width - (flat ? 0 : tail);
  const h = live.height - (flat ? tail : 0);
  const r = Math.min(live.radius, w / 2, h / 2);
  const length = (flat ? w : h) - 2 * r;
  const foot = clamp(live.spread, 0.02, 1) * length;
  const start = r + (length - foot) * live.at;
  // The tip leans away from the middle, as a speaker's tail does.
  const tip = start + foot * clamp(live.at, 0, 1);
  const arc = (px: number, py: number): Segment => ({
    type: "A",
    rx: r,
    ry: r,
    rotation: 0,
    largeArc: false,
    sweep: true,
    x: px,
    y: py,
  });
  const line = (px: number, py: number): Segment => ({ type: "L", x: px, y: py });
  const out: Segment[] = [{ type: "M", x: x + r, y }];
  if (side === "top") {
    out.push(line(x + start, y), line(x + tip, y - tail), line(x + start + foot, y));
  }
  out.push(line(x + w - r, y), arc(x + w, y + r));
  if (side === "right") {
    out.push(line(x + w, y + start), line(x + w + tail, y + tip), line(x + w, y + start + foot));
  }
  out.push(line(x + w, y + h - r), arc(x + w - r, y + h));
  if (side === "bottom") {
    out.push(line(x + start + foot, y + h), line(x + tip, y + h + tail), line(x + start, y + h));
  }
  out.push(line(x + r, y + h), arc(x, y + h - r));
  if (side === "left") {
    out.push(line(x, y + start + foot), line(x - tail, y + tip), line(x, y + start));
  }
  out.push(line(x, y + r), arc(x + r, y), { type: "Z" });
  return out;
}

export function liveSegments(live: LiveShape): Segment[] {
  switch (live.kind) {
    case "rect":
      return rectSegments(live);
    case "ellipse":
      return ellipseSegments(live);
    case "polygon":
      return softened(
        spokes(live, live.sides, () => 1),
        live.round,
      );
    case "star":
      return softened(
        spokes(live, live.points * 2, (i) => (i % 2 ? clamp(1 - live.depth, 0.02, 1) : 1)),
        live.round,
      );
    case "arrow":
      return arrowSegments(live);
    case "bubble":
      return bubbleSegments(live);
  }
}

export const livePath = (live: LiveShape): string => serializePath(liveSegments(live));

/** Defaults for a new shape filling the given box. */
export function newLive(
  kind: LiveKind,
  box: { x: number; y: number; width: number; height: number },
): LiveShape {
  const b = { x: box.x, y: box.y, width: box.width, height: box.height };
  switch (kind) {
    case "rect":
      return { ...b, kind, corners: [0, 0, 0, 0] };
    case "ellipse":
      return { ...b, kind, start: 0, sweep: 360, inner: 0 };
    case "polygon":
      return { ...b, kind, sides: 6, round: 0 };
    case "star":
      return { ...b, kind, points: 5, depth: 0.55, round: 0 };
    case "arrow":
      return { ...b, kind, head: 0.4, thickness: 0.6 };
    case "bubble":
      return {
        ...b,
        kind,
        radius: Math.round(Math.min(b.width, b.height) * 0.16 * 100) / 100,
        side: "bottom",
        at: 0.12,
        tail: 0.22,
        spread: 0.24,
      };
  }
}

/** The adjustable numbers of a shape, also for plain rectangles and ellipses. */
export function liveOf(node: VectorNode | undefined): LiveShape | null {
  if (!node) return null;
  if (node.type === "path") return node.live ?? null;
  if (node.type === "rect") {
    const { x, y, width, height } = node;
    const r = Math.min(node.rx ?? 0, width / 2, height / 2);
    return { kind: "rect", x, y, width, height, corners: [r, r, r, r] };
  }
  if (node.type === "ellipse") {
    const { cx, cy, rx, ry } = node;
    return {
      kind: "ellipse",
      x: cx - rx,
      y: cy - ry,
      width: rx * 2,
      height: ry * 2,
      start: 0,
      sweep: 360,
      inner: 0,
    };
  }
  return null;
}

/** The node drawn from other numbers. What a plain rectangle or ellipse can say stays one. */
export function withLive(node: VectorNode, live: LiveShape): VectorNode {
  if (node.type === "group") return node;
  const { d: _, live: _old, type: _type, ...base } = toPathNode(node);
  const { x, y, width, height } = live;
  if (live.kind === "rect" && !live.corner && new Set(live.corners).size === 1) {
    const rx = live.corners[0];
    return { ...base, type: "rect", x, y, width, height, ...(rx > 0 && { rx }) };
  }
  if (live.kind === "ellipse" && Math.abs(live.sweep) >= 360 && live.inner === 0) {
    const rx = width / 2;
    const ry = height / 2;
    return { ...base, type: "ellipse", cx: x + rx, cy: y + ry, rx, ry };
  }
  return { ...base, type: "path", d: livePath(live), live };
}

/** The same shape in another box; corner radii keep their size. */
export function scaleLive(live: LiveShape, sx: number, sy: number, x: number, y: number) {
  const next = { ...live, x, y, width: live.width * sx, height: live.height * sy };
  return next as LiveShape;
}
