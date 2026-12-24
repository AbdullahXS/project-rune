/** Repeat patterns. Each fills its frame cell by cell. */
import { curve, Drawing, n, type Point, polar, regular, star, TAU } from "../draw.ts";
import { fbm, hash, random } from "../random.ts";
import { choice, num, toggle, type VectorGenerator } from "../types.ts";

const COLORS = ["#F4F1EA", "#1F3A5F", "#D9623B", "#E9B44C", "#4C956C"];
const ground = toggle("ground", "Ground colour", true);

type Draw = VectorGenerator["draw"];

export function pattern(
  id: string,
  label: string,
  settings: VectorGenerator["settings"],
  draw: (d: Drawing, input: Parameters<Draw>[0]) => void,
  colors = COLORS,
): VectorGenerator {
  return {
    id,
    version: 1,
    label,
    category: "Patterns",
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

export const drawing = (i: {
  width: number;
  height: number;
  colors: Parameters<Draw>[0]["colors"];
}) => new Drawing(i.width, i.height, i.colors);

/** Calls `each` for every cell of a grid with `across` columns that covers the frame. */
function cells(
  d: Drawing,
  across: number,
  each: (x: number, y: number, size: number, col: number, row: number) => void,
) {
  const size = d.width / across;
  const rows = Math.ceil(d.height / size - 1e-6);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < across; col++) each(col * size, row * size, size, col, row);
  }
}

export const geometric = pattern(
  "geometric",
  "Geometric tiles",
  [num("across", "Tiles across", 3, 16, 7), num("variety", "Shapes", 1, 5, 4)],
  (d, { seed, settings }) => {
    const r = random(seed);
    cells(d, settings.across as number, (x, y, s) => {
      const fill = d.ink(r.int(0, 7));
      const kind = r.int(0, (settings.variety as number) - 1);
      const turn = r.int(0, 3);
      const c: Point[] = [
        [x, y],
        [x + s, y],
        [x + s, y + s],
        [x, y + s],
      ];
      if (kind === 0) d.poly([c[turn]!, c[(turn + 1) % 4]!, c[(turn + 2) % 4]!], { fill });
      else if (kind === 1) {
        const [a, b, e] = [c[turn]!, c[(turn + 1) % 4]!, c[(turn + 3) % 4]!];
        const sweep = 1;
        d.path(
          `M${n(a[0])} ${n(a[1])}L${n(b[0])} ${n(b[1])}A${n(s)} ${n(s)} 0 0 ${sweep} ${n(e[0])} ${n(e[1])}Z`,
          { fill },
        );
      } else if (kind === 2) d.circle(x + s / 2, y + s / 2, s * 0.36, { fill });
      else if (kind === 3) d.poly(regular(x + s / 2, y + s / 2, s / 2, 4), { fill });
      else d.rect(x + s * 0.18, y + s * 0.18, s * 0.64, s * 0.64, { fill });
    });
  },
);

export const truchet = pattern(
  "truchet",
  "Truchet",
  [
    num("across", "Tiles across", 3, 20, 8),
    num("weight", "Line weight", 4, 60, 22),
    choice("style", "Style", [
      ["arcs", "Arcs"],
      ["lines", "Diagonals"],
      ["fills", "Filled corners"],
    ]),
  ],
  (d, { seed, settings }) => {
    const r = random(seed);
    cells(d, settings.across as number, (x, y, s) => {
      const flip = r.chance(0.5);
      const w = (s * (settings.weight as number)) / 100;
      const h = n(s / 2);
      if (settings.style === "lines") {
        d.line(
          flip ? `M${n(x)} ${n(y)}l${n(s)} ${n(s)}` : `M${n(x + s)} ${n(y)}l${n(-s)} ${n(s)}`,
          d.ink(0),
          w,
        );
        return;
      }
      const arcs = flip
        ? [
            `M${n(x + h)} ${n(y)}A${h} ${h} 0 0 1 ${n(x)} ${n(y + h)}`,
            `M${n(x + s)} ${n(y + h)}A${h} ${h} 0 0 0 ${n(x + h)} ${n(y + s)}`,
          ]
        : [
            `M${n(x + h)} ${n(y)}A${h} ${h} 0 0 0 ${n(x + s)} ${n(y + h)}`,
            `M${n(x)} ${n(y + h)}A${h} ${h} 0 0 1 ${n(x + h)} ${n(y + s)}`,
          ];
      if (settings.style === "fills") {
        const corner = flip
          ? [`L${n(x)} ${n(y)}Z`, `L${n(x + s)} ${n(y + s)}Z`]
          : [`L${n(x + s)} ${n(y)}Z`, `L${n(x)} ${n(y + s)}Z`];
        d.path(arcs[0] + corner[0]!, { fill: d.ink(0) });
        d.path(arcs[1] + corner[1]!, { fill: d.ink(1) });
      } else for (const a of arcs) d.line(a, d.ink(0), w);
    });
  },
);

export const waves = pattern(
  "waves",
  "Wave lines",
  [
    num("lines", "Lines", 4, 40, 14),
    num("height", "Wave height", 0, 100, 45),
    num("cycles", "Waves across", 1, 12, 4),
    num("weight", "Line weight", 1, 40, 10),
    num("drift", "Shift per line", 0, 100, 20),
  ],
  (d, { seed, settings }) => {
    const rows = settings.lines as number;
    const gap = d.height / rows;
    const cycles = settings.cycles as number;
    const phase = random(seed)() * TAU;
    for (let row = 0; row < rows; row++) {
      const points: Point[] = [];
      for (let i = 0; i <= cycles * 8; i++) {
        const t = i / (cycles * 8);
        const a = t * cycles * TAU + phase + row * ((settings.drift as number) / 100) * Math.PI;
        points.push([
          t * d.width,
          (row + 0.5) * gap + Math.sin(a) * gap * ((settings.height as number) / 100),
        ]);
      }
      d.line(curve(points), d.ink(row), (gap * (settings.weight as number)) / 40);
    }
  },
);

export const scales = pattern(
  "scales",
  "Scales",
  [num("across", "Scales across", 3, 20, 8), num("rings", "Rings", 1, 5, 3)],
  (d, { seed, settings }) => {
    const size = d.width / (settings.across as number);
    const radius = size / 2;
    const rows = Math.ceil(d.height / radius) + 2;
    const rings = settings.rings as number;
    // Lower rows overlap the ones above.
    for (let row = 0; row < rows; row++) {
      for (let col = -1; col <= (settings.across as number); col++) {
        const cx = col * size + (row % 2 ? size : radius);
        const cy = row * radius;
        const start = Math.floor(hash(col, row, seed) * 8);
        for (let k = 0; k < rings; k++) {
          d.circle(cx, cy, radius * (1 - k / rings), { fill: d.ink(start + k) });
        }
      }
    }
  },
);

export const terrazzo = pattern(
  "terrazzo",
  "Terrazzo",
  [num("chips", "Chips", 30, 700, 260), num("size", "Chip size", 5, 100, 35)],
  (d, { seed, settings }) => {
    const r = random(seed);
    const size = (d.width * (settings.size as number)) / 1000;
    for (let i = 0; i < (settings.chips as number); i++) {
      const cx = r() * d.width;
      const cy = r() * d.height;
      const s = size * r.range(0.25, 1.2);
      const sides = r.int(3, 6);
      const turn = r() * TAU;
      d.poly(
        Array.from({ length: sides }, (_, k) =>
          polar(cx, cy, s * r.range(0.45, 1), turn + (k / sides) * TAU),
        ),
        { fill: d.ink(r.int(0, 7)) },
      );
    }
  },
  ["#EFE9E1", "#3D405B", "#E07A5F", "#81B29A", "#F2CC8F"],
);

export const memphis = pattern(
  "memphis",
  "Memphis",
  [num("across", "Density", 3, 12, 6), num("size", "Size", 20, 90, 55)],
  (d, { seed, settings }) => {
    const r = random(seed);
    cells(d, settings.across as number, (x, y, s) => {
      const cx = x + s * r.range(0.25, 0.75);
      const cy = y + s * r.range(0.25, 0.75);
      const z = (s * (settings.size as number)) / 200;
      const ink = d.ink(r.int(0, 7));
      const turn = r() * TAU;
      const kind = r.int(0, 5);
      if (kind === 0) d.poly(regular(cx, cy, z, 3, turn), { fill: ink });
      else if (kind === 1)
        d.circle(cx, cy, z * 0.7, { fill: "none", stroke: ink, width: z * 0.25 });
      else if (kind === 2) {
        const points = Array.from(
          { length: 7 },
          (_, i): Point => [cx - z + (i * z) / 3, cy + (i % 2 ? z * 0.3 : -z * 0.3)],
        );
        d.line(curve(points), ink, z * 0.2);
      } else if (kind === 3) {
        const a = polar(cx, cy, z, turn);
        const b = polar(cx, cy, z, turn + Math.PI);
        d.line(`M${n(a[0])} ${n(a[1])}L${n(b[0])} ${n(b[1])}`, ink, z * 0.3);
      } else if (kind === 4) {
        for (let i = 0; i < 9; i++)
          d.circle(cx + ((i % 3) - 1) * z * 0.6, cy + (Math.floor(i / 3) - 1) * z * 0.6, z * 0.12, {
            fill: ink,
          });
      } else
        d.path(`M${n(cx - z)} ${n(cy)}A${n(z)} ${n(z)} 0 0 1 ${n(cx + z)} ${n(cy)}Z`, {
          fill: ink,
        });
    });
  },
);

export const islamic = pattern(
  "islamic",
  "Star tiling",
  [
    num("across", "Stars across", 2, 12, 4),
    num("points", "Points", 6, 16, 8, 2),
    num("depth", "Star depth", 30, 85, 62),
    num("weight", "Line weight", 1, 20, 4),
  ],
  (d, { settings }) => {
    const size = d.width / (settings.across as number);
    const points = settings.points as number;
    const w = (size * (settings.weight as number)) / 200;
    const inner = (settings.depth as number) / 100;
    for (let row = 0; row * size <= d.height; row++) {
      for (let col = 0; col <= (settings.across as number); col++) {
        const [cx, cy] = [col * size, row * size];
        d.poly(star(cx, cy, size / 2, (size / 2) * inner, points), {
          fill: d.ink(0),
          stroke: d.ink(2),
          width: w,
        });
        d.poly(regular(cx, cy, size * 0.14, points), { fill: d.ink(1) });
        d.poly(
          star(
            cx + size / 2,
            cy + size / 2,
            size * 0.29,
            size * 0.29 * inner,
            points,
            Math.PI / points,
          ),
          {
            fill: "none",
            stroke: d.ink(3),
            width: w,
          },
        );
      }
    }
  },
  ["#0F2A43", "#1B6B8F", "#E9C46A", "#F4F1DE", "#E76F51"],
);

export const isometric = pattern(
  "isometric",
  "Isometric cubes",
  [num("across", "Cubes across", 3, 20, 7), num("gaps", "Missing cubes", 0, 70, 0)],
  (d, { seed, settings }) => {
    const w = d.width / (settings.across as number);
    const r = w / Math.sqrt(3);
    for (let row = 0; row * r * 1.5 <= d.height + r; row++) {
      for (let col = 0; col <= (settings.across as number); col++) {
        if (hash(col, row, seed + 9) * 100 < (settings.gaps as number)) continue;
        const cx = col * w + (row % 2 ? w / 2 : 0);
        const cy = row * r * 1.5;
        const p = regular(cx, cy, r, 6);
        const c: Point = [cx, cy];
        d.poly([p[0]!, p[1]!, c, p[5]!], { fill: d.ink(0) });
        d.poly([p[1]!, p[2]!, p[3]!, c], { fill: d.ink(1) });
        d.poly([c, p[3]!, p[4]!, p[5]!], { fill: d.ink(2) });
      }
    }
  },
  ["#F1FAEE", "#A8DADC", "#457B9D", "#1D3557"],
);

export const plaid = pattern(
  "plaid",
  "Plaid",
  [num("repeat", "Repeats", 1, 8, 3), num("bands", "Bands", 2, 9, 5)],
  (d, { seed, settings }) => {
    const r = random(seed);
    const size = d.width / (settings.repeat as number);
    const bands = Array.from({ length: settings.bands as number }, () => ({
      at: r() * 0.9,
      w: r.range(0.02, 0.22),
      ink: r.int(0, 7),
      opacity: r.range(0.3, 0.75),
    }));
    for (const b of bands) {
      const style = { fill: d.ink(b.ink), opacity: b.opacity };
      for (let i = 0; i * size < d.width; i++)
        d.rect((i + b.at) * size, 0, b.w * size, d.height, style);
      for (let i = 0; i * size < d.height; i++)
        d.rect(0, (i + b.at) * size, d.width, b.w * size, style);
    }
  },
  ["#8E1F2F", "#14213D", "#E5C687", "#2A6F4F", "#F2F2F2"],
);

export const dots = pattern(
  "dots",
  "Dots with fall-off",
  [
    num("across", "Dots across", 6, 45, 22),
    num("size", "Dot size", 10, 100, 70),
    choice("falloff", "Fall-off", [
      ["down", "Top to bottom"],
      ["side", "Side to side"],
      ["centre", "From the centre"],
      ["none", "None"],
    ]),
    toggle("offset", "Offset rows", true),
  ],
  (d, { settings }) => {
    cells(d, settings.across as number, (x, y, s, _, row) => {
      const cx = x + s / 2 + (settings.offset && row % 2 ? s / 2 : 0);
      const cy = y + s / 2;
      const t =
        settings.falloff === "down"
          ? cy / d.height
          : settings.falloff === "side"
            ? cx / d.width
            : settings.falloff === "centre"
              ? Math.hypot(cx / d.width - 0.5, cy / d.height - 0.5) * 1.5
              : 0;
      const radius = (s / 2) * ((settings.size as number) / 100) * Math.max(0, 1 - t);
      if (radius > 0.4) d.circle(cx, cy, radius, { fill: d.ink(0) });
    });
  },
);

export const contours = pattern(
  "contours",
  "Contour lines",
  [
    num("levels", "Levels", 4, 24, 11),
    num("scale", "Hills", 1, 6, 3),
    num("detail", "Detail", 1, 4, 2),
    num("weight", "Line weight", 1, 12, 3),
  ],
  (d, { seed, settings }) => {
    const step = d.width / 70;
    const cols = 70;
    const rows = Math.ceil(d.height / step);
    const scale = settings.scale as number;
    const field: number[] = [];
    for (let y = 0; y <= rows; y++) {
      for (let x = 0; x <= cols; x++) {
        field.push(
          fbm(x / cols, (y * step) / d.width, scale, scale, settings.detail as number, seed),
        );
      }
    }
    const value = (x: number, y: number) => field[y * (cols + 1) + x]!;
    const low = field.reduce((a, b) => Math.min(a, b), 1);
    const high = field.reduce((a, b) => Math.max(a, b), 0);
    const levels = settings.levels as number;
    for (let l = 1; l <= levels; l++) {
      const level = low + ((high - low) * l) / (levels + 1);
      let path = "";
      // Marching squares: a segment in each cell that the level crosses.
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const v = [value(x, y), value(x + 1, y), value(x + 1, y + 1), value(x, y + 1)];
          const corner: Point[] = [
            [x, y],
            [x + 1, y],
            [x + 1, y + 1],
            [x, y + 1],
          ];
          const cross: Point[] = [];
          for (let i = 0; i < 4; i++) {
            const j = (i + 1) % 4;
            if (v[i]! < level === v[j]! < level) continue;
            const t = (level - v[i]!) / (v[j]! - v[i]!);
            const [a, b] = [corner[i]!, corner[j]!];
            cross.push([(a[0] + (b[0] - a[0]) * t) * step, (a[1] + (b[1] - a[1]) * t) * step]);
          }
          for (let i = 0; i + 1 < cross.length; i += 2) {
            path += `M${n(cross[i]![0])} ${n(cross[i]![1])}L${n(cross[i + 1]![0])} ${n(cross[i + 1]![1])}`;
          }
        }
      }
      d.path(
        path,
        {
          fill: "none",
          stroke: d.ink(l - 1),
          width: (settings.weight as number) * (d.width / 1000),
        },
        `Level ${l}`,
      );
    }
  },
);

export const PATTERNS = [
  geometric,
  truchet,
  waves,
  scales,
  terrazzo,
  memphis,
  islamic,
  isometric,
  plaid,
  dots,
  contours,
];
