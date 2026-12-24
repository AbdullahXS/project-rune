/** Organic and geometric compositions, decoration and scenes. */
import { curve, type Drawing, n, type Point, polar, polygon, regular, star, TAU } from "../draw.ts";
import { drawable, word } from "../letters.ts";
import { fbm, hash, noise, random } from "../random.ts";
import {
  type Category,
  choice,
  num,
  type Setting,
  text,
  toggle,
  type VectorGenerator,
} from "../types.ts";
import { drawing } from "./patterns.ts";

const COLORS = ["#FBF7F0", "#22333B", "#E4572E", "#F3A712", "#2E86AB"];
const ground = toggle("ground", "Ground colour", true);

export function make(
  id: string,
  label: string,
  category: Category,
  settings: Setting[],
  draw: (d: Drawing, input: Parameters<VectorGenerator["draw"]>[0]) => void,
  colors = COLORS,
): VectorGenerator {
  return {
    id,
    version: 1,
    label,
    category,
    kind: "vector",
    settings: [...settings, ground],
    colors,
    draw(input) {
      const d = drawing(input);
      d.ground(input.settings.ground === true);
      draw(d, input);
      return d;
    },
  };
}

const middle = (d: Drawing) => ({
  cx: d.width / 2,
  cy: d.height / 2,
  r: Math.min(d.width, d.height) / 2,
});

function blobPoints(
  cx: number,
  cy: number,
  radius: number,
  points: number,
  wobble: number,
  seed: number,
): Point[] {
  const r = random(seed);
  return Array.from({ length: points }, (_, i) =>
    polar(cx, cy, radius * (1 - r() * wobble), (i / points) * TAU),
  );
}

const blob = make(
  "blob",
  "Blobs",
  "Shapes",
  [
    num("points", "Points", 3, 16, 7),
    num("wobble", "Irregularity", 0, 80, 35),
    num("layers", "Layers", 1, 6, 1),
  ],
  (d, { seed, settings }) => {
    const { cx, cy, r } = middle(d);
    const layers = settings.layers as number;
    for (let i = 0; i < layers; i++) {
      d.path(
        curve(
          blobPoints(
            cx,
            cy,
            r * 0.85 * (1 - (i / layers) * 0.75),
            settings.points as number,
            (settings.wobble as number) / 100,
            seed + i,
          ),
          true,
        ),
        {
          fill: d.ink(i),
        },
      );
    }
  },
);

const layered = make(
  "layered-waves",
  "Layered waves",
  "Shapes",
  [
    num("layers", "Layers", 2, 9, 5),
    num("peaks", "Peaks", 2, 12, 4),
    num("height", "Height", 5, 100, 55),
    choice("edge", "Edge", [
      ["smooth", "Smooth"],
      ["sharp", "Sharp"],
      ["steps", "Steps"],
    ]),
  ],
  (d, { seed, settings }) => {
    const r = random(seed);
    const layers = settings.layers as number;
    const peaks = settings.peaks as number;
    for (let i = 0; i < layers; i++) {
      const base = d.height * (0.25 + (0.7 * i) / layers);
      const lift = (d.height / layers) * ((settings.height as number) / 50);
      const points: Point[] = Array.from({ length: peaks + 1 }, (_, k) => [
        (k / peaks) * d.width,
        base + (r() - 0.5) * lift,
      ]);
      let top: string;
      if (settings.edge === "smooth") top = curve(points);
      else if (settings.edge === "sharp")
        top = `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}`;
      else
        top = `M0 ${n(points[0]![1])}${points
          .slice(1)
          .map(([x, y]) => `H${n(x - d.width / peaks / 2)}V${n(y)}`)
          .join("")}H${d.width}`;
      d.path(`${top}L${d.width} ${d.height}L0 ${d.height}Z`, { fill: d.ink(i) });
    }
  },
  ["#FDF0D5", "#669BBC", "#003049", "#C1121F", "#780000"],
);

const organic = make(
  "organic",
  "Organic shapes",
  "Shapes",
  [
    num("count", "Shapes", 2, 30, 9),
    num("size", "Size", 5, 60, 25),
    num("wobble", "Irregularity", 0, 80, 45),
  ],
  (d, { seed, settings }) => {
    const r = random(seed);
    for (let i = 0; i < (settings.count as number); i++) {
      const size = d.width * ((settings.size as number) / 100) * r.range(0.3, 1);
      d.path(
        curve(
          blobPoints(
            r() * d.width,
            r() * d.height,
            size,
            r.int(5, 9),
            (settings.wobble as number) / 100,
            seed + i * 7,
          ),
          true,
        ),
        {
          fill: d.ink(i),
          opacity: r.range(0.65, 1),
        },
      );
    }
  },
);

const sunburst = make(
  "sunburst",
  "Sunburst",
  "Decoration",
  [
    num("rays", "Rays", 6, 90, 24),
    num("width", "Ray width", 10, 90, 50),
    num("core", "Centre", 0, 60, 18),
    num("x", "Across", 0, 100, 50),
    num("y", "Down", 0, 100, 50),
  ],
  (d, { seed, settings }) => {
    const cx = (d.width * (settings.x as number)) / 100;
    const cy = (d.height * (settings.y as number)) / 100;
    const reach = Math.hypot(d.width, d.height);
    const rays = settings.rays as number;
    const turn = random(seed)() * TAU;
    const half = (Math.PI / rays) * ((settings.width as number) / 100);
    for (let i = 0; i < rays; i++) {
      const a = turn + (i / rays) * TAU;
      d.poly([[cx, cy], polar(cx, cy, reach, a - half), polar(cx, cy, reach, a + half)], {
        fill: d.ink(i % 2),
      });
    }
    d.circle(cx, cy, (Math.min(d.width, d.height) * (settings.core as number)) / 100, {
      fill: d.ink(2),
    });
  },
  ["#FFE8A3", "#F77F00", "#FCBF49", "#D62828"],
);

const spiral = make(
  "spiral",
  "Spiral",
  "Shapes",
  [
    num("turns", "Turns", 1, 20, 7),
    num("weight", "Line weight", 1, 60, 16),
    num("arms", "Arms", 1, 6, 1),
    choice("style", "Style", [
      ["line", "Line"],
      ["dots", "Dots"],
      ["square", "Square"],
    ]),
  ],
  (d, { seed, settings }) => {
    const { cx, cy, r } = middle(d);
    const turns = settings.turns as number;
    const arms = settings.arms as number;
    const start = random(seed)() * TAU;
    const w = (r * (settings.weight as number)) / 1000;
    for (let arm = 0; arm < arms; arm++) {
      const steps = settings.style === "square" ? turns * 4 : turns * 36;
      const points = Array.from({ length: steps + 1 }, (_, i) => {
        const t = i / steps;
        const a = start + (arm / arms) * TAU + t * turns * TAU;
        return polar(cx, cy, r * 0.9 * t, a);
      });
      if (settings.style === "dots")
        for (let i = 4; i < points.length; i += 4)
          d.circle(points[i]![0], points[i]![1], w * 2 * (0.3 + i / points.length), {
            fill: d.ink(arm),
          });
      else d.line(`M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}`, d.ink(arm), w);
    }
  },
);

/** A closed rose curve: petals around a centre. */
function rose(
  cx: number,
  cy: number,
  r: number,
  depth: number,
  petals: number,
  turn: number,
): string {
  const steps = Math.min(720, petals * 24);
  return polygon(
    Array.from({ length: steps }, (_, i) => {
      const a = (i / steps) * TAU;
      return polar(cx, cy, r * (1 - depth + depth * Math.cos(petals * a)), a + turn);
    }),
  );
}

const rosette = make(
  "rosette",
  "Rosette",
  "Decoration",
  [
    num("petals", "Petals", 3, 36, 12),
    num("layers", "Layers", 1, 10, 5),
    num("depth", "Petal depth", 2, 45, 18),
    num("twist", "Twist", 0, 100, 50),
  ],
  (d, { seed, settings }) => {
    const { cx, cy, r } = middle(d);
    const layers = settings.layers as number;
    const petals = settings.petals as number;
    const turn = random(seed)() * TAU;
    for (let i = 0; i < layers; i++) {
      d.path(
        rose(
          cx,
          cy,
          r * 0.92 * (1 - i / (layers + 0.5)),
          (settings.depth as number) / 100,
          petals,
          turn + ((i * (settings.twist as number)) / 100) * (Math.PI / petals) * 2,
        ),
        {
          fill: d.ink(i),
        },
      );
    }
  },
);

const guilloche = make(
  "guilloche",
  "Guilloche",
  "Decoration",
  [
    num("waves", "Waves", 4, 60, 18),
    num("strands", "Strands", 2, 36, 16),
    num("depth", "Depth", 3, 40, 14),
    num("hole", "Centre", 10, 80, 45),
    num("weight", "Line weight", 1, 10, 2),
  ],
  (d, { seed, settings }) => {
    const { cx, cy, r } = middle(d);
    const waves = settings.waves as number;
    const strands = settings.strands as number;
    const base = r * 0.9;
    const inner = (base * (settings.hole as number)) / 100;
    const depth = (base * (settings.depth as number)) / 100;
    const turn = random(seed)() * TAU;
    for (const [ring, size] of [
      [base - depth, depth],
      [inner + depth, depth * 0.8],
    ] as const) {
      for (let s = 0; s < strands; s++) {
        const phase = (s / strands) * TAU;
        const points = Array.from({ length: waves * 12 }, (_, i) => {
          const a = (i / (waves * 12)) * TAU;
          return polar(cx, cy, ring + size * Math.sin(waves * a + phase), a + turn);
        });
        d.line(
          polygon(points),
          d.ink(ring > base / 2 ? 0 : 1),
          ((settings.weight as number) * r) / 1000,
        );
      }
    }
    d.circle(cx, cy, inner * 0.8, { fill: "none", stroke: d.ink(2), width: r / 120 });
  },
  ["#F7F3E9", "#1D4E89", "#7D1538", "#6B705C"],
);

const lowpoly = make(
  "low-poly",
  "Low poly",
  "Shapes",
  [num("across", "Triangles across", 3, 24, 9), num("jitter", "Irregularity", 0, 100, 70)],
  (d, { seed, settings }) => {
    const across = settings.across as number;
    const size = d.width / across;
    const rows = Math.ceil(d.height / size);
    const j = (settings.jitter as number) / 100;
    const point = (x: number, y: number): Point => [
      x * size + (x > 0 && x < across ? (hash(x, y, seed) - 0.5) * size * j : 0),
      y * (d.height / rows) + (y > 0 && y < rows ? (hash(x, y, seed + 1) - 0.5) * size * j : 0),
    ];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < across; x++) {
        const [a, b, c, e] = [point(x, y), point(x + 1, y), point(x + 1, y + 1), point(x, y + 1)];
        for (const [k, tri] of [
          [a, b, c],
          [a, c, e],
        ].entries()) {
          // Neighbouring triangles take neighbouring inks, following a soft field.
          const v =
            noise((x / across) * 3, (y / rows) * 3, 8, 8, seed) +
            (hash(x * 2 + k, y, seed) - 0.5) * 0.35;
          const ink = d.ink(Math.floor(v * 4));
          d.poly(tri, {
            fill: ink,
            stroke: ink,
            width: 1,
            opacity: 0.72 + hash(y, x * 2 + k, seed) * 0.28,
          });
        }
      }
    }
  },
  ["#FFFFFF", "#0B3954", "#087E8B", "#BFD7EA", "#FF5A5F"],
);

/** Sutherland-Hodgman: the part of `shape` nearer to a than to b. */
function clipHalf(shape: Point[], a: Point, b: Point): Point[] {
  const nx = b[0] - a[0];
  const ny = b[1] - a[1];
  const mid = (nx * (a[0] + b[0]) + ny * (a[1] + b[1])) / 2;
  const side = (p: Point) => nx * p[0] + ny * p[1] - mid;
  const out: Point[] = [];
  for (let i = 0; i < shape.length; i++) {
    const p = shape[i]!;
    const q = shape[(i + 1) % shape.length]!;
    const sp = side(p);
    const sq = side(q);
    if (sp <= 0) out.push(p);
    if (sp < 0 !== sq < 0 && sp !== sq) {
      const t = sp / (sp - sq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

const voronoi = make(
  "voronoi",
  "Voronoi cells",
  "Shapes",
  [
    num("cells", "Cells", 8, 300, 80),
    num("gap", "Line weight", 0, 30, 6),
    num("even", "Evenness", 0, 8, 1),
  ],
  (d, { seed, settings }) => {
    const r = random(seed);
    const sites: Point[] = Array.from({ length: settings.cells as number }, () => [
      r() * d.width,
      r() * d.height,
    ]);
    const frame: Point[] = [
      [0, 0],
      [d.width, 0],
      [d.width, d.height],
      [0, d.height],
    ];
    const cell = (site: Point) =>
      sites.reduce(
        (shape, other) =>
          other === site || shape.length === 0 ? shape : clipHalf(shape, site, other),
        frame,
      );
    // Lloyd's relaxation: move each site to the middle of its cell.
    for (let pass = 0; pass < (settings.even as number); pass++) {
      const next = sites.map((s): Point => {
        const c = cell(s);
        if (c.length === 0) return s;
        return [
          c.reduce((a, p) => a + p[0], 0) / c.length,
          c.reduce((a, p) => a + p[1], 0) / c.length,
        ];
      });
      sites.splice(0, sites.length, ...next);
    }
    for (const [i, site] of sites.entries()) {
      d.path(polygon(cell(site)), {
        fill: d.ink(Math.floor(hash(i, 3, seed) * 8)),
        ...((settings.gap as number) > 0 && {
          stroke: 0,
          width: ((settings.gap as number) * d.width) / 1000,
        }),
      });
    }
  },
);

const packing = make(
  "circle-packing",
  "Circle packing",
  "Shapes",
  [
    num("count", "Circles", 20, 600, 220),
    num("max", "Largest", 3, 30, 12),
    num("gap", "Gap", 0, 30, 4),
    choice("style", "Style", [
      ["fill", "Filled"],
      ["ring", "Rings"],
    ]),
  ],
  (d, { seed, settings }) => {
    const r = random(seed);
    const placed: [number, number, number][] = [];
    const max = (d.width * (settings.max as number)) / 100;
    const gap = ((settings.gap as number) * d.width) / 1000;
    for (let tries = 0; tries < 6000 && placed.length < (settings.count as number); tries++) {
      const x = r() * d.width;
      const y = r() * d.height;
      let radius = Math.min(max, x, y, d.width - x, d.height - y);
      for (const [cx, cy, cr] of placed) {
        radius = Math.min(radius, Math.hypot(x - cx, y - cy) - cr - gap);
        if (radius < d.width / 160) break;
      }
      if (radius < d.width / 160) continue;
      placed.push([x, y, radius]);
      const ink = d.ink(r.int(0, 7));
      if (settings.style === "ring")
        d.circle(x, y, radius * 0.9, { fill: "none", stroke: ink, width: radius * 0.18 });
      else d.circle(x, y, radius, { fill: ink });
    }
  },
);

const flow = make(
  "flow-field",
  "Flow lines",
  "Shapes",
  [
    num("lines", "Lines", 40, 900, 320),
    num("length", "Length", 5, 80, 30),
    num("scale", "Swirls", 1, 6, 2),
    num("turn", "Bend", 1, 8, 3),
    num("weight", "Line weight", 1, 30, 5),
  ],
  (d, { seed, settings }) => {
    const r = random(seed);
    const scale = settings.scale as number;
    const step = d.width / 120;
    for (let i = 0; i < (settings.lines as number); i++) {
      let x = r() * d.width;
      let y = r() * d.height;
      const points: Point[] = [[x, y]];
      for (let k = 0; k < (settings.length as number); k++) {
        const a =
          fbm(x / d.width, y / d.width, scale, scale, 2, seed) * TAU * (settings.turn as number);
        x += Math.cos(a) * step;
        y += Math.sin(a) * step;
        if (x < 0 || y < 0 || x > d.width || y > d.height) break;
        points.push([x, y]);
      }
      if (points.length > 2)
        d.line(
          `M${points.map(([px, py]) => `${n(px)} ${n(py)}`).join("L")}`,
          d.ink(r.int(0, 7)),
          ((settings.weight as number) * d.width) / 1000,
        );
    }
  },
);

const halftone = make(
  "halftone",
  "Halftone",
  "Decoration",
  [
    num("across", "Dots across", 10, 55, 34),
    num("angle", "Screen angle", 0, 90, 25),
    num("contrast", "Contrast", 0, 100, 60),
    choice("source", "Follows", [
      ["clouds", "Soft clouds"],
      ["fade", "Fade"],
      ["orb", "Sphere"],
    ]),
    choice("dot", "Dot", [
      ["circle", "Round"],
      ["square", "Square"],
      ["line", "Line"],
    ]),
  ],
  (d, { seed, settings }) => {
    const s = d.width / (settings.across as number);
    const a = ((settings.angle as number) * Math.PI) / 180;
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    const reach = Math.ceil(Math.hypot(d.width, d.height) / s / 2) + 1;
    for (let j = -reach; j <= reach; j++) {
      for (let i = -reach; i <= reach; i++) {
        const x = d.width / 2 + (i * cos - j * sin) * s;
        const y = d.height / 2 + (i * sin + j * cos) * s;
        if (x < 0 || y < 0 || x > d.width || y > d.height) continue;
        let v =
          settings.source === "fade"
            ? x / d.width
            : settings.source === "orb"
              ? 1 - Math.hypot(x - d.width * 0.4, y - d.height * 0.38) / (d.width * 0.6)
              : fbm(x / d.width, y / d.width, 3, 3, 3, seed);
        v = Math.min(1, Math.max(0, (v - 0.5) * (1 + (settings.contrast as number) / 40) + 0.5));
        const size = s * 0.68 * v;
        if (size < s * 0.06) continue;
        if (settings.dot === "square")
          d.rect(x - size * 0.7, y - size * 0.7, size * 1.4, size * 1.4, { fill: d.ink(0) });
        else if (settings.dot === "line")
          d.line(
            `M${n(x - (cos * s) / 2)} ${n(y - (sin * s) / 2)}L${n(x + (cos * s) / 2)} ${n(y + (sin * s) / 2)}`,
            d.ink(0),
            size,
          );
        else d.circle(x, y, size, { fill: d.ink(0) });
      }
    }
  },
);

// ── badges, frames, ornaments ────────────────────────────────────────────────

const badge = make(
  "badge",
  "Badge",
  "Decoration",
  [
    choice("edge", "Edge", [
      ["scallop", "Scalloped"],
      ["burst", "Burst"],
      ["circle", "Circle"],
      ["shield", "Shield"],
      ["hexagon", "Hexagon"],
    ]),
    num("points", "Teeth", 8, 48, 24),
    num("rings", "Inner rings", 0, 3, 2),
    text("initials", "Letters", "R"),
    toggle("stars", "Stars", true),
  ],
  (d, { seed, settings }) => {
    const { cx, cy, r } = middle(d);
    const R = r * 0.92;
    const points = settings.points as number;
    if (settings.edge === "scallop")
      d.path(rose(cx, cy, R, 0.04, points, random(seed)()), { fill: d.ink(0) });
    else if (settings.edge === "burst")
      d.poly(star(cx, cy, R, R * 0.88, points), { fill: d.ink(0) });
    else if (settings.edge === "hexagon") d.poly(regular(cx, cy, R, 6), { fill: d.ink(0) });
    else if (settings.edge === "shield")
      d.path(
        `M${n(cx - R * 0.8)} ${n(cy - R * 0.85)}H${n(cx + R * 0.8)}V${n(cy)}C${n(cx + R * 0.8)} ${n(cy + R * 0.6)} ${n(cx + R * 0.3)} ${n(cy + R * 0.85)} ${n(cx)} ${n(cy + R)}C${n(cx - R * 0.3)} ${n(cy + R * 0.85)} ${n(cx - R * 0.8)} ${n(cy + R * 0.6)} ${n(cx - R * 0.8)} ${n(cy)}Z`,
        { fill: d.ink(0) },
      );
    else d.circle(cx, cy, R, { fill: d.ink(0) });
    for (let i = 0; i < (settings.rings as number); i++)
      d.circle(cx, cy, R * (0.7 - i * 0.07), { fill: "none", stroke: d.ink(1), width: R * 0.018 });
    const letters = drawable(settings.initials as string);
    if (letters.length)
      d.line(word(letters, cx, cy, R * (letters.length > 1 ? 0.36 : 0.56)), d.ink(1), R * 0.065);
    if (settings.stars)
      for (const dx of [-0.2, 0, 0.2])
        d.poly(star(cx + dx * R, cy + R * 0.42, R * 0.07, R * 0.03, 5), { fill: d.ink(2) });
  },
  ["#F4EFE6", "#1F2A44", "#F4EFE6", "#C9A227"],
);

const seal = make(
  "seal",
  "Seal",
  "Decoration",
  [
    text("around", "Around the edge", "MADE WITH CARE", 28),
    text("initials", "Centre letters", "R"),
    num("teeth", "Teeth", 16, 80, 44),
  ],
  (d, { settings }) => {
    const { cx, cy, r } = middle(d);
    const R = r * 0.94;
    d.poly(star(cx, cy, R, R * 0.93, settings.teeth as number), { fill: d.ink(0) });
    d.circle(cx, cy, R * 0.86, { fill: "none", stroke: 0, width: R * 0.015 });
    d.circle(cx, cy, R * 0.6, { fill: "none", stroke: 0, width: R * 0.015 });
    const chars = [...(settings.around as string).toUpperCase()].slice(0, 28);
    const size = R * 0.14;
    for (const [i, c] of chars.entries()) {
      const a = -Math.PI / 2 + (i / chars.length) * TAU;
      const [x, y] = polar(cx, cy, R * 0.73, a);
      const glyph = drawable(c, 1)[0];
      // Each letter stands on the circle: drawn upright, then turned about its own middle.
      if (glyph) d.line(turned(word([glyph], x, y, size), x, y, a + Math.PI / 2), 0, R * 0.024);
    }
    const letters = drawable(settings.initials as string);
    if (letters.length)
      d.line(word(letters, cx, cy, R * (letters.length > 1 ? 0.3 : 0.5)), 0, R * 0.06);
  },
  ["#F4EFE6", "#7D1538"],
);

/** Path data from `letter` turned about a point. H and V become lines first. */
function turned(d: string, cx: number, cy: number, angle: number): string {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  let x = 0;
  let y = 0;
  return d.replace(/([MLCHVZ])([^MLCHVZ]*)/g, (_, cmd: string, rest: string) => {
    if (cmd === "Z") return "Z";
    const v = (rest.match(/-?(?:\d*\.\d+|\d+)/g) ?? []).map(Number);
    const pairs: Point[] = [];
    if (cmd === "H") pairs.push([v[0]!, y]);
    else if (cmd === "V") pairs.push([x, v[0]!]);
    else for (let i = 0; i + 1 < v.length; i += 2) pairs.push([v[i]!, v[i + 1]!]);
    [x, y] = pairs.at(-1) ?? [x, y];
    const out = pairs.map(
      ([px, py]) =>
        `${n(cx + (px - cx) * cos - (py - cy) * sin)} ${n(cy + (px - cx) * sin + (py - cy) * cos)}`,
    );
    return (cmd === "H" || cmd === "V" ? "L" : cmd) + out.join(" ");
  });
}

const frame = make(
  "frame",
  "Frames",
  "Decoration",
  [
    choice("style", "Style", [
      ["double", "Double line"],
      ["deco", "Art deco"],
      ["dots", "Beaded"],
      ["wave", "Wavy"],
      ["corners", "Corners only"],
    ]),
    num("margin", "Margin", 2, 20, 6),
    num("weight", "Line weight", 1, 30, 8),
  ],
  (d, { settings }) => {
    const s = Math.min(d.width, d.height);
    const m = (s * (settings.margin as number)) / 100;
    const w = (s * (settings.weight as number)) / 1000;
    const [W, H] = [d.width - 2 * m, d.height - 2 * m];
    const stroke = { fill: "none" as const, stroke: d.ink(0), width: w };
    if (settings.style === "double") {
      d.rect(m, m, W, H, stroke);
      d.rect(m + w * 2.5, m + w * 2.5, W - w * 5, H - w * 5, { ...stroke, width: w / 3 });
    } else if (settings.style === "dots") {
      const step = w * 3.2;
      const perimeter = [
        [m, m, 1, 0, W],
        [m + W, m, 0, 1, H],
        [m + W, m + H, -1, 0, W],
        [m, m + H, 0, -1, H],
      ] as const;
      for (const [x, y, dx, dy, length] of perimeter) {
        const count = Math.max(2, Math.min(120, Math.round(length / step)));
        for (let i = 0; i < count; i++)
          d.circle(x + (dx * length * i) / count, y + (dy * length * i) / count, w, {
            fill: d.ink(0),
          });
      }
    } else if (settings.style === "wave") {
      const points: Point[] = [];
      const sides = [
        [m, m, 1, 0, W],
        [m + W, m, 0, 1, H],
        [m + W, m + H, -1, 0, W],
        [m, m + H, 0, -1, H],
      ] as const;
      for (const [x, y, dx, dy, length] of sides) {
        const count = Math.max(4, 2 * Math.round(length / (w * 8)));
        for (let i = 0; i < count; i++) {
          const out = i % 2 ? w * 1.4 : -w * 1.4;
          points.push([
            x + (dx * length * i) / count + dy * out,
            y + (dy * length * i) / count - dx * out,
          ]);
        }
      }
      d.path(curve(points, true), stroke);
    } else {
      const c = s * 0.09;
      if (settings.style === "deco")
        d.rect(m + c / 3, m + c / 3, W - (2 * c) / 3, H - (2 * c) / 3, { ...stroke, width: w / 2 });
      for (const [x, y, sx, sy] of [
        [m, m, 1, 1],
        [m + W, m, -1, 1],
        [m + W, m + H, -1, -1],
        [m, m + H, 1, -1],
      ] as const) {
        d.line(`M${n(x)} ${n(y + sy * c)}V${n(y)}H${n(x + sx * c)}`, d.ink(0), w);
        if (settings.style === "deco") {
          for (const k of [0.45, 0.7])
            d.line(`M${n(x)} ${n(y + sy * c * k)}H${n(x + sx * c * k)}V${n(y)}`, d.ink(1), w / 2);
        }
      }
    }
  },
  ["#FBF7F0", "#2B2D42", "#B08D57"],
);

const ornament = make(
  "ornament",
  "Ornament",
  "Decoration",
  [num("arms", "Arms", 4, 16, 8, 2), num("detail", "Detail", 2, 7, 4)],
  (d, { seed, settings }) => {
    const { cx, cy, r } = middle(d);
    const arms = settings.arms as number;
    const rand = random(seed);
    const pieces = Array.from({ length: settings.detail as number }, (_, i) => ({
      at: ((i + 0.6) / ((settings.detail as number) + 0.4)) * r * 0.86,
      size: r * rand.range(0.05, 0.13),
      kind: rand.int(0, 2),
      offset: rand.chance(0.5) ? Math.PI / arms : 0,
      ink: rand.int(0, 3),
    }));
    for (const p of pieces) {
      for (let k = 0; k < arms; k++) {
        const a = (k / arms) * TAU + p.offset;
        const [x, y] = polar(cx, cy, p.at, a);
        if (p.kind === 0) d.circle(x, y, p.size * 0.6, { fill: d.ink(p.ink) });
        else if (p.kind === 1)
          d.poly(
            [
              polar(x, y, p.size * 1.5, a),
              polar(x, y, p.size * 0.55, a + Math.PI / 2),
              polar(x, y, p.size * 1.5, a + Math.PI),
              polar(x, y, p.size * 0.55, a - Math.PI / 2),
            ],
            { fill: d.ink(p.ink) },
          );
        else d.circle(x, y, p.size, { fill: "none", stroke: d.ink(p.ink), width: r * 0.012 });
      }
    }
    d.poly(star(cx, cy, r * 0.12, r * 0.05, arms), { fill: d.ink(0) });
  },
);

const divider = make(
  "divider",
  "Dividers",
  "Decoration",
  [
    choice("style", "Style", [
      ["diamond", "Line and diamond"],
      ["wave", "Wave"],
      ["dots", "Dots"],
      ["leaf", "Leaves"],
      ["zigzag", "Zigzag"],
    ]),
    num("repeat", "Repeats", 2, 40, 12),
    num("weight", "Line weight", 1, 30, 8),
  ],
  (d, { settings }) => {
    const [W, cy] = [d.width, d.height / 2];
    const w = ((settings.weight as number) * W) / 1600;
    const count = settings.repeat as number;
    const step = (W * 0.84) / count;
    const x0 = W * 0.08;
    const s = Math.min(step / 2, d.height * 0.3);
    if (settings.style === "diamond") {
      d.line(
        `M${n(x0)} ${n(cy)}H${n(W / 2 - s * 1.5)}M${n(W / 2 + s * 1.5)} ${n(cy)}H${n(W - x0)}`,
        d.ink(0),
        w,
      );
      d.poly(regular(W / 2, cy, s, 4), { fill: d.ink(1) });
    } else if (settings.style === "dots") {
      for (let i = 0; i <= count; i++)
        d.circle(x0 + i * step, cy, w * (i % 2 ? 1 : 2), { fill: d.ink(i % 2) });
    } else if (settings.style === "leaf") {
      d.line(`M${n(x0)} ${n(cy)}H${n(W - x0)}`, d.ink(0), w);
      for (let i = 0; i < count; i++) {
        const x = x0 + i * step;
        const up = i % 2 ? 1 : -1;
        d.path(
          `M${n(x)} ${n(cy)}Q${n(x + s * 0.2)} ${n(cy + up * s * 1.3)} ${n(x + s * 1.4)} ${n(cy + up * s)}Q${n(x + s)} ${n(cy)} ${n(x)} ${n(cy)}Z`,
          { fill: d.ink(1) },
        );
      }
    } else {
      const points: Point[] = Array.from({ length: count * 2 + 1 }, (_, i) => [
        x0 + (i * step) / 2,
        cy + (i % 2 ? -s : s) * 0.6,
      ]);
      d.line(
        settings.style === "wave"
          ? curve(points)
          : `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}`,
        d.ink(0),
        w,
      );
    }
  },
  ["#FBF7F0", "#2B2D42", "#B08D57"],
);

const confetti = make(
  "confetti",
  "Confetti",
  "Decoration",
  [
    num("pieces", "Pieces", 30, 600, 180),
    num("size", "Size", 5, 60, 22),
    num("clear", "Clear centre", 0, 80, 30),
  ],
  (d, { seed, settings }) => {
    const r = random(seed);
    const size = (d.width * (settings.size as number)) / 1000;
    const clear = (settings.clear as number) / 100;
    for (let i = 0; i < (settings.pieces as number); i++) {
      const x = r() * d.width;
      const y = r() * d.height;
      if (Math.hypot(x / d.width - 0.5, y / d.height - 0.5) * 2 < clear) continue;
      const s = size * r.range(0.4, 1.2);
      const ink = d.ink(r.int(0, 7));
      const a = r() * TAU;
      const kind = r.int(0, 3);
      if (kind === 0) d.circle(x, y, s * 0.45, { fill: ink });
      else if (kind === 1)
        d.poly(
          [
            polar(x, y, s, a),
            polar(x, y, s * 0.45, a + 1.9),
            polar(x, y, s, a + Math.PI),
            polar(x, y, s * 0.45, a - 1.25),
          ],
          { fill: ink },
        );
      else if (kind === 2) d.poly(regular(x, y, s * 0.7, 3, a), { fill: ink });
      else
        d.line(
          curve([
            polar(x, y, s, a),
            polar(x, y, s * 0.4, a + 1.6),
            polar(x, y, s * 0.4, a - 1.6),
            polar(x, y, s, a + Math.PI),
          ]),
          ink,
          s * 0.25,
        );
    }
  },
);

// ── scenes ───────────────────────────────────────────────────────────────────

const city = make(
  "city",
  "City skyline",
  "Scenes",
  [
    num("rows", "Depth", 1, 4, 3),
    num("towers", "Buildings", 5, 30, 14),
    num("height", "Height", 20, 90, 55),
    num("windows", "Lit windows", 0, 100, 35),
    toggle("moon", "Moon", true),
  ],
  (d, { seed, settings }) => {
    const r = random(seed);
    const rows = settings.rows as number;
    if (settings.moon)
      d.circle(d.width * r.range(0.15, 0.85), d.height * 0.2, d.height * 0.08, { fill: d.ink(3) });
    for (let row = 0; row < rows; row++) {
      const w = d.width / (settings.towers as number);
      const front = row === rows - 1;
      for (let i = -1; i <= (settings.towers as number); i++) {
        const x = i * w + r() * w * 0.4;
        const h =
          d.height *
          ((settings.height as number) / 100) *
          r.range(0.35, 1) *
          (1 - (rows - 1 - row) * -0.05) *
          (front ? 0.75 : 1);
        const bw = w * r.range(0.75, 1.15);
        const ink = d.ink(row % 3);
        const opacity = front ? 1 : 0.45 + (0.5 * row) / rows;
        d.rect(x, d.height - h, bw, h, { fill: ink, opacity });
        if (r.chance(0.3))
          d.rect(x + bw * 0.25, d.height - h - w * 0.3, bw * 0.5, w * 0.3, { fill: ink, opacity });
        if (r.chance(0.12))
          d.line(`M${n(x + bw / 2)} ${n(d.height - h)}V${n(d.height - h - w)}`, ink, w * 0.06);
        if (!front) continue;
        const across = 3;
        for (let wy = d.height - h + w * 0.25; wy < d.height - w * 0.3; wy += w * 0.34) {
          for (let k = 0; k < across; k++) {
            if (r() * 100 < (settings.windows as number))
              d.rect(x + bw * (0.14 + k * 0.28), wy, bw * 0.16, w * 0.16, { fill: d.ink(3) });
          }
        }
      }
    }
  },
  ["#14213D", "#3C5A80", "#24395B", "#0B1426", "#FFD166"],
);

const range = make(
  "mountains",
  "Mountain range",
  "Scenes",
  [
    num("ranges", "Ranges", 1, 6, 4),
    num("peaks", "Peaks", 2, 8, 4),
    num("height", "Height", 10, 80, 45),
    num("rough", "Roughness", 0, 100, 45),
    toggle("sun", "Sun", true),
  ],
  (d, { seed, settings }) => {
    const r = random(seed);
    const ranges = settings.ranges as number;
    if (settings.sun)
      d.circle(d.width * r.range(0.2, 0.8), d.height * 0.28, d.height * 0.11, { fill: d.ink(0) });
    const peaks = settings.peaks as number;
    for (let i = 0; i < ranges; i++) {
      const base = d.height * (0.5 + (0.45 * i) / ranges);
      const tall = (d.height * (settings.height as number)) / 100;
      const points: Point[] = [];
      const steps = 64;
      const offset = r();
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const ridge = 1 - Math.abs(noise((t + offset) * peaks, i, 256, 256, seed + i) * 2 - 1);
        const jag =
          (fbm(t, i / 10, 12, 12, 3, seed + i) - 0.5) * ((settings.rough as number) / 100);
        points.push([t * d.width, base - tall * (1 - i / (ranges + 1)) * (ridge * 0.8 + jag)]);
      }
      d.path(
        `M0 ${d.height}L${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}L${d.width} ${d.height}Z`,
        { fill: d.ink(1 + i) },
      );
    }
  },
  ["#FDE2CF", "#F4845F", "#B5838D", "#6D597A", "#355070", "#1D2D44"],
);

const poster = make(
  "poster",
  "Abstract poster",
  "Scenes",
  [
    num("across", "Columns", 2, 7, 4),
    num("merge", "Large blocks", 0, 100, 35),
    toggle("lines", "Fine lines", true),
  ],
  (d, { seed, settings }) => {
    const r = random(seed);
    const across = settings.across as number;
    const m = d.width * 0.06;
    const size = (d.width - 2 * m) / across;
    const rows = Math.floor((d.height - 2 * m) / size);
    const top = (d.height - rows * size) / 2;
    const taken = new Set<string>();
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < across; x++) {
        if (taken.has(`${x},${y}`)) continue;
        const free = x + 1 < across && y + 1 < rows && !taken.has(`${x + 1},${y}`);
        const big = free && r() * 100 < (settings.merge as number) ? 2 : 1;
        for (let j = 0; j < big; j++) for (let i = 0; i < big; i++) taken.add(`${x + i},${y + j}`);
        const [px, py, s] = [m + x * size, top + y * size, size * big];
        const a = r.int(0, 7);
        const b = a + r.int(1, 2);
        d.rect(px, py, s, s, { fill: d.ink(a) });
        const kind = r.int(0, 5);
        const turn = r.int(0, 3);
        const c: Point[] = [
          [px, py],
          [px + s, py],
          [px + s, py + s],
          [px, py + s],
        ];
        if (kind === 0) d.circle(px + s / 2, py + s / 2, s * 0.42, { fill: d.ink(b) });
        else if (kind === 1)
          d.poly([c[turn]!, c[(turn + 1) % 4]!, c[(turn + 2) % 4]!], { fill: d.ink(b) });
        else if (kind === 2) {
          const [p, q, o] = [c[turn]!, c[(turn + 2) % 4]!, c[(turn + 1) % 4]!];
          d.path(
            `M${n(o[0])} ${n(o[1])}L${n(p[0])} ${n(p[1])}A${n(s)} ${n(s)} 0 0 0 ${n(q[0])} ${n(q[1])}Z`,
            { fill: d.ink(b) },
          );
        } else if (kind === 3)
          for (let k = 1; k < 4; k++)
            d.circle(px + s / 2, py + s / 2, s * 0.14 * (4 - k), { fill: d.ink(a + k) });
        else if (kind === 4)
          for (let k = 0; k < 5; k += 2) d.rect(px, py + (k * s) / 5, s, s / 5, { fill: d.ink(b) });
        else
          d.path(
            `M${n(px)} ${n(py + s)}A${n(s / 2)} ${n(s / 2)} 0 0 1 ${n(px + s)} ${n(py + s)}Z`,
            { fill: d.ink(b) },
          );
      }
    }
    if (settings.lines)
      d.rect(m / 2, m / 2, d.width - m, d.height - m, {
        fill: "none",
        stroke: d.ink(0),
        width: d.width / 500,
      });
  },
  ["#F2EBDD", "#1B1B1E", "#D1495B", "#EDAE49", "#00798C"],
);

export const SHAPE_GENERATORS = [blob, organic, layered, spiral, lowpoly, voronoi, packing, flow];
export const DECORATION_GENERATORS = [
  sunburst,
  rosette,
  guilloche,
  halftone,
  badge,
  seal,
  frame,
  ornament,
  divider,
  confetti,
];
export const SCENE_GENERATORS = [city, range, poster];
