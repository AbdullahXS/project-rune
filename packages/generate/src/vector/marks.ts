/** Simple logo marks made of editable shapes: monograms, grid symbols and negative space. */
import { curve, n, type Point, polar, regular, TAU } from "../draw.ts";
import { drawable, LETTER_H, LETTER_W, letter, word } from "../letters.ts";
import { random } from "../random.ts";
import { choice, num, text, toggle } from "../types.ts";
import { make } from "./shapes.ts";

const COLORS = ["#FFFFFF", "#111827", "#2563EB", "#F59E0B"];
const container = choice("container", "Shape", [
  ["circle", "Circle"],
  ["square", "Rounded square"],
  ["hexagon", "Hexagon"],
  ["diamond", "Diamond"],
  ["none", "None"],
]);

function holder(d: Parameters<Parameters<typeof make>[4]>[0], kind: string, outline: boolean) {
  const [cx, cy, r] = [d.width / 2, d.height / 2, Math.min(d.width, d.height) * 0.4];
  const style = outline
    ? { fill: "none" as const, stroke: d.ink(0), width: r * 0.09 }
    : { fill: d.ink(0) };
  if (kind === "circle") d.circle(cx, cy, r, style);
  else if (kind === "square") d.rect(cx - r, cy - r, r * 2, r * 2, style, r * 0.34);
  else if (kind === "hexagon") d.poly(regular(cx, cy, r * 1.08, 6), style);
  else if (kind === "diamond") d.poly(regular(cx, cy, r * 1.2, 4), style);
  return { cx, cy, r };
}

const monogram = make(
  "monogram",
  "Monogram",
  "Logo marks",
  [
    text("initials", "Initials", "RN"),
    container,
    choice("layout", "Letters", [
      ["row", "Side by side"],
      ["overlap", "Overlapped"],
      ["stack", "Stacked"],
    ]),
    num("weight", "Line weight", 20, 100, 50),
    toggle("outline", "Outline shape", false),
    toggle("accent", "Accent dot", false),
  ],
  (d, { settings }) => {
    const kind = settings.container as string;
    const outline = settings.outline === true;
    const { cx, cy, r } = holder(d, kind, outline);
    const letters = drawable(settings.initials as string);
    if (letters.length === 0) return;
    const ink = kind === "none" || outline ? d.ink(0) : 0;
    const size = r * [1, 0.78, 0.58][letters.length - 1]!;
    const w = size * ((settings.weight as number) / 400);
    if (settings.layout === "overlap") {
      const s = size * 1.15;
      const step = (LETTER_W * s) / LETTER_H / 1.9;
      for (const [i, c] of letters.entries()) {
        const x = cx + (i - (letters.length - 1) / 2) * step - (LETTER_W * s) / LETTER_H / 2;
        d.line(letter(c, x, cy - s / 2, s), i % 2 ? d.ink(1) : ink, w);
      }
    } else if (settings.layout === "stack") {
      const s = size * (letters.length > 1 ? 0.82 : 1);
      for (const [i, c] of letters.entries()) {
        d.line(word([c], cx, cy + (i - (letters.length - 1) / 2) * s * 1.2, s), ink, w);
      }
    } else d.line(word(letters, cx, cy, size), ink, w);
    if (settings.accent) d.circle(cx + r * 0.62, cy - r * 0.62, r * 0.12, { fill: d.ink(2) });
  },
  COLORS,
);

const symbol = make(
  "grid-symbol",
  "Grid symbol",
  "Logo marks",
  [
    num("grid", "Grid", 2, 5, 3),
    choice("symmetry", "Symmetry", [
      ["mirror", "Mirrored"],
      ["turn", "Turned four ways"],
      ["none", "Free"],
    ]),
    num("round", "Curves", 0, 100, 60),
  ],
  (d, { seed, settings }) => {
    const size = Math.min(d.width, d.height) * 0.76;
    const count = settings.grid as number;
    const cell = size / count;
    const [x0, y0] = [(d.width - size) / 2, (d.height - size) / 2];
    const r = random(seed);
    const chosen = new Map<string, [number, number, number]>();
    for (let y = 0; y < count; y++) {
      for (let x = 0; x < count; x++) {
        // Cells that mirror one another share one decision.
        const [mx, my] = [count - 1 - x, count - 1 - y];
        const key =
          settings.symmetry === "mirror"
            ? `${Math.min(x, mx)},${y}`
            : settings.symmetry === "turn"
              ? `${Math.min(x, mx)},${Math.min(y, my)}`
              : `${x},${y}`;
        let pick = chosen.get(key);
        if (!pick) {
          pick = [
            r() * 100 < (settings.round as number) ? r.int(2, 3) : r.int(0, 1),
            r.int(0, 3),
            r.int(0, 2),
          ];
          chosen.set(key, pick);
        }
        const [kind, turn, ink] = pick;
        const flipX = settings.symmetry !== "none" && x > mx;
        const flipY = settings.symmetry === "turn" && y > my;
        if (kind === 0 && ink === 2) continue;
        const p: Point[] = [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ];
        const at = (i: number): Point => {
          const [u, v] = p[(i + turn) % 4]!;
          return [x0 + (x + (flipX ? 1 - u : u)) * cell, y0 + (y + (flipY ? 1 - v : v)) * cell];
        };
        const fill = d.ink(ink);
        if (kind === 0) d.rect(x0 + x * cell, y0 + y * cell, cell, cell, { fill });
        else if (kind === 1) d.poly([at(0), at(1), at(3)], { fill });
        else if (kind === 2) {
          const [a, b, c] = [at(0), at(1), at(3)];
          const sweep = flipX !== flipY ? 0 : 1;
          d.path(
            `M${n(a[0])} ${n(a[1])}L${n(b[0])} ${n(b[1])}A${n(cell)} ${n(cell)} 0 0 ${sweep} ${n(c[0])} ${n(c[1])}Z`,
            { fill },
          );
        } else d.circle(x0 + (x + 0.5) * cell, y0 + (y + 0.5) * cell, cell / 2, { fill });
      }
    }
  },
  COLORS,
);

const negative = make(
  "negative-space",
  "Negative space",
  "Logo marks",
  [
    container,
    choice("cut", "Cut out", [
      ["letter", "A letter"],
      ["slices", "Slices"],
      ["rings", "Rings"],
      ["arrow", "Arrow"],
      ["leaf", "Leaf"],
    ]),
    text("initials", "Initial", "R", 1),
    num("weight", "Cut width", 20, 100, 55),
  ],
  (d, { seed, settings }) => {
    const kind = settings.container === "none" ? "circle" : (settings.container as string);
    const { cx, cy, r } = holder(d, kind, false);
    const w = (r * (settings.weight as number)) / 400;
    const rand = random(seed);
    // Cuts are drawn in the ground colour over the shape.
    if (settings.cut === "letter") {
      d.line(word(drawable(settings.initials as string, 1), cx, cy, r * 1.05), 0, w * 1.4);
    } else if (settings.cut === "slices") {
      const a = rand.range(-1.2, 1.2);
      for (const k of [-0.28, 0.02, 0.32]) {
        const [mx, my] = polar(cx, cy, r * k, a + Math.PI / 2);
        const [p, q] = [polar(mx, my, r * 1.3, a), polar(mx, my, r * 1.3, a + Math.PI)];
        d.line(`M${n(p[0])} ${n(p[1])}L${n(q[0])} ${n(q[1])}`, 0, w * (1 - Math.abs(k)));
      }
    } else if (settings.cut === "rings") {
      const turn = rand() * TAU;
      for (const k of [0.68, 0.36]) {
        const points = Array.from({ length: 10 }, (_, i) =>
          polar(cx, cy, r * k, turn + k * 9 + (i / 12) * TAU),
        );
        d.line(curve(points), 0, w);
      }
    } else if (settings.cut === "arrow") {
      d.line(
        `M${n(cx - r * 0.42)} ${n(cy + r * 0.42)}L${n(cx + r * 0.38)} ${n(cy - r * 0.38)}M${n(cx - r * 0.12)} ${n(cy - r * 0.4)}H${n(cx + r * 0.4)}V${n(cy + r * 0.12)}`,
        0,
        w,
      );
    } else {
      d.path(
        `M${n(cx - r * 0.5)} ${n(cy + r * 0.5)}C${n(cx - r * 0.55)} ${n(cy - r * 0.25)} ${n(cx)} ${n(cy - r * 0.62)} ${n(cx + r * 0.58)} ${n(cy - r * 0.58)}C${n(cx + r * 0.62)} ${n(cy)} ${n(cx + r * 0.25)} ${n(cy + r * 0.55)} ${n(cx - r * 0.5)} ${n(cy + r * 0.5)}Z`,
        { fill: 0 },
      );
      d.line(
        `M${n(cx - r * 0.6)} ${n(cy + r * 0.6)}Q${n(cx - r * 0.1)} ${n(cy)} ${n(cx + r * 0.3)} ${n(cy - r * 0.3)}`,
        d.ink(0),
        w * 0.7,
      );
    }
  },
  COLORS,
);

export const MARKS = [monogram, symbol, negative];
