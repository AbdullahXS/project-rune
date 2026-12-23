/**
 * Original vector artwork for templates and patterns. Every paint is a colour token, so a drawing
 * follows the project's palette. No bitmaps and nothing fetched from anywhere.
 */
import type { IdFactory, VectorAsset, VectorNode } from "@rune/document";

export type Ink = "bg" | "surface" | "text" | "muted" | "accent" | "onAccent" | "border" | "pop";

export interface Art {
  name: string;
  width: number;
  height: number;
  parts: Part[];
}

export type Part = {
  fill?: Ink | "none";
  stroke?: Ink;
  sw?: number;
  opacity?: number;
} & (
  | { d: string }
  | { rect: [x: number, y: number, w: number, h: number, rx?: number] }
  | { oval: [cx: number, cy: number, rx: number, ry: number] }
);

const paint = (ink: Ink | "none") => (ink === "none" ? ink : { token: `color.${ink}` });

export function artAsset(art: Art, ids: IdFactory): VectorAsset {
  const nodes: VectorAsset["nodes"] = {};
  const rootIds: string[] = [];
  for (const part of art.parts) {
    const id = ids("v");
    const base = {
      id,
      fill: paint(part.fill ?? (part.stroke ? "none" : "accent")),
      ...(part.stroke && {
        stroke: paint(part.stroke),
        strokeWidth: part.sw ?? 2,
        strokeLinecap: "round" as const,
        strokeLinejoin: "round" as const,
      }),
      ...(part.opacity !== undefined && { opacity: part.opacity }),
    };
    let node: VectorNode;
    if ("d" in part) node = { ...base, type: "path", d: part.d };
    else if ("rect" in part) {
      const [x, y, width, height, rx] = part.rect;
      node = { ...base, type: "rect", x, y, width, height, ...(rx !== undefined && { rx }) };
    } else {
      const [cx, cy, rx, ry] = part.oval;
      node = { ...base, type: "ellipse", cx, cy, rx, ry };
    }
    nodes[id] = node;
    rootIds.push(id);
  }
  return {
    id: ids("a"),
    kind: "vector",
    name: art.name,
    viewBox: [0, 0, art.width, art.height],
    nodes,
    rootIds,
    origin: "generated",
  };
}

const n = (v: number) => Math.round(v * 100) / 100;
const art = (name: string, width: number, height: number, parts: Part[]): Art => ({
  name,
  width,
  height,
  parts,
});

const disc = (cx: number, cy: number, r: number, fill: Ink, opacity?: number): Part => ({
  oval: [cx, cy, r, r],
  fill,
  ...(opacity !== undefined && { opacity }),
});
const ring = (
  cx: number,
  cy: number,
  r: number,
  stroke: Ink,
  sw: number,
  opacity?: number,
): Part => ({
  oval: [cx, cy, r, r],
  stroke,
  sw,
  ...(opacity !== undefined && { opacity }),
});
const box = (
  x: number,
  y: number,
  w: number,
  h: number,
  fill: Ink,
  rx = 0,
  opacity?: number,
): Part => ({ rect: [x, y, w, h, rx], fill, ...(opacity !== undefined && { opacity }) });
const path = (d: string, fill: Ink, opacity?: number): Part => ({
  d,
  fill,
  ...(opacity !== undefined && { opacity }),
});
const line = (d: string, stroke: Ink, sw: number, opacity?: number): Part => ({
  d,
  stroke,
  sw,
  ...(opacity !== undefined && { opacity }),
});

/** An arc from `from` to `to` degrees, clockwise from twelve o'clock. */
export function arc(cx: number, cy: number, r: number, from: number, to: number): string {
  const at = (deg: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `${n(cx + r * Math.cos(a))} ${n(cy + r * Math.sin(a))}`;
  };
  const sweep = Math.min(359.9, to - from);
  return `M${at(from)}A${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${at(from + sweep)}`;
}

/** A small deterministic generator, so artwork is the same every time it is built. */
function random(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

// ── charts ────────────────────────────────────────────────────────────────────

export function barChart(values: readonly number[], highlight = -1, w = 320, h = 140): Art {
  const max = Math.max(...values, 1);
  const slot = w / values.length;
  const bar = slot * 0.56;
  return art("Bar chart", w, h, [
    line(`M0 ${h - 1}L${w} ${h - 1}`, "border", 2),
    ...values.map((v, i) => {
      const height = Math.max(4, (v / max) * (h - 8));
      return box(
        n(i * slot + (slot - bar) / 2),
        n(h - 2 - height),
        n(bar),
        n(height),
        i === highlight || highlight < 0 ? "accent" : "border",
        Math.min(6, bar / 2),
      );
    }),
  ]);
}

export function lineChart(values: readonly number[], w = 480, h = 180): Art {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const x = (i: number) => n((i / (values.length - 1)) * (w - 16) + 8);
  const y = (v: number) => n(h - 12 - ((v - min) / (max - min || 1)) * (h - 28));
  const d = values
    .map((v, i) => {
      if (i === 0) return `M${x(0)} ${y(v)}`;
      const mid = n((x(i - 1) + x(i)) / 2);
      return `C${mid} ${y(values[i - 1]!)} ${mid} ${y(v)} ${x(i)} ${y(v)}`;
    })
    .join("");
  const last = values.length - 1;
  return art("Line chart", w, h, [
    ...[0.25, 0.5, 0.75].map((t) => line(`M0 ${n(h * t)}L${w} ${n(h * t)}`, "border", 1)),
    path(`${d}L${x(last)} ${h}L${x(0)} ${h}Z`, "accent", 0.14),
    line(d, "accent", 3),
    disc(x(last), y(values[last]!), 6, "accent"),
  ]);
}

export function donut(shares: readonly number[], w = 160): Art {
  const inks: Ink[] = ["accent", "pop", "text", "muted", "border"];
  const total = shares.reduce((a, b) => a + b, 0) || 1;
  let from = 0;
  return art(
    "Donut chart",
    w,
    w,
    shares.map((s, i) => {
      const sweep = (s / total) * 360;
      const part = line(arc(w / 2, w / 2, w * 0.4, from, from + sweep - 3), inks[i % 5]!, w * 0.14);
      from += sweep;
      return part;
    }),
  );
}

/** Concentric progress rings, one per value in percent. */
export function rings(percents: readonly number[], size = 180): Art {
  const inks: Ink[] = ["accent", "pop", "text"];
  const sw = size * 0.09;
  const c = size / 2;
  return art(
    "Progress rings",
    size,
    size,
    percents.flatMap((p, i) => {
      const r = n(c - sw / 2 - i * sw * 1.35);
      return [
        ring(c, c, r, "border", sw),
        line(arc(c, c, r, 0, Math.max(1, p) * 3.6), inks[i % 3]!, sw),
      ];
    }),
  );
}

export function sparkline(values: readonly number[], w = 120, h = 36): Art {
  const chart = lineChart(values, w, h);
  return art("Sparkline", w, h, [
    { ...(chart.parts[chart.parts.length - 2] as Part), sw: 2.5 } as Part,
  ]);
}

// ── scenes and objects ────────────────────────────────────────────────────────

export function mountains(w = 800, h = 600): Art {
  const x = (f: number) => n(w * f);
  const y = (f: number) => n(h * f);
  return art("Mountain landscape", w, h, [
    box(0, 0, w, h, "accent", 0, 0.12),
    disc(x(0.72), y(0.28), n(h * 0.14), "pop"),
    path(
      `M0 ${y(0.7)}L${x(0.28)} ${y(0.34)}L${x(0.46)} ${y(0.58)}L${x(0.66)} ${y(0.4)}L${w} ${y(0.74)}L${w} ${h}L0 ${h}Z`,
      "accent",
      0.55,
    ),
    path(
      `M${x(0.22)} ${y(0.42)}L${x(0.28)} ${y(0.34)}L${x(0.34)} ${y(0.42)}L${x(0.3)} ${y(0.41)}L${x(0.28)} ${y(0.45)}L${x(0.25)} ${y(0.4)}Z`,
      "bg",
    ),
    path(
      `M0 ${y(0.82)}C${x(0.2)} ${y(0.62)} ${x(0.4)} ${y(0.7)} ${x(0.55)} ${y(0.8)}S${x(0.85)} ${y(0.66)} ${w} ${y(0.72)}L${w} ${h}L0 ${h}Z`,
      "accent",
    ),
    path(
      `M0 ${y(0.92)}C${x(0.3)} ${y(0.78)} ${x(0.6)} ${y(0.98)} ${w} ${y(0.86)}L${w} ${h}L0 ${h}Z`,
      "text",
    ),
    ...[0.1, 0.15, 0.82, 0.88, 0.93].map((f, i) =>
      path(
        `M${x(f)} ${y(0.74 + (i % 2) * 0.03)}L${x(f + 0.025)} ${y(0.86)}L${x(f - 0.025)} ${y(0.86)}Z`,
        "text",
      ),
    ),
  ]);
}

export function sunWaves(w = 600, h = 600): Art {
  const cx = w / 2;
  const cy = h * 0.46;
  const r = Math.min(w, h) * 0.26;
  return art("Sun over water", w, h, [
    disc(cx, cy, n(r * 1.45), "pop", 0.22),
    disc(cx, cy, n(r), "pop"),
    ...[0, 1, 2, 3].map((i) => {
      const y = n(h * (0.6 + i * 0.1));
      const s = w / 6;
      let d = `M0 ${y}`;
      for (let k = 0; k < 3; k++) d += `q${n(s / 2)} ${n(-h * 0.045)} ${n(s)} 0t${n(s)} 0`;
      return path(`${d}L${w} ${h}L0 ${h}Z`, i % 2 ? "text" : "accent", i === 0 ? 0.6 : 1);
    }),
  ]);
}

export function bauhaus(w = 600, h = 600, seed = 3): Art {
  const rand = random(seed);
  const cols = Math.max(2, Math.round(w / 150));
  const rows = Math.max(2, Math.round(h / (w / cols)));
  const cw = w / cols;
  const ch = h / rows;
  const inks: Ink[] = ["accent", "pop", "text", "surface"];
  const parts: Part[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = n(c * cw);
      const y = n(r * ch);
      const x2 = n(x + cw);
      const y2 = n(y + ch);
      const bg = inks[Math.floor(rand() * 4)]!;
      let fg = inks[Math.floor(rand() * 4)]!;
      if (fg === bg) fg = inks[(inks.indexOf(bg) + 1) % 4]!;
      parts.push(box(x, y, n(cw + 0.5), n(ch + 0.5), bg));
      const shape = Math.floor(rand() * 5);
      if (shape === 0)
        parts.push(disc(n(x + cw / 2), n(y + ch / 2), n(Math.min(cw, ch) * 0.36), fg));
      else if (shape === 1)
        parts.push(path(`M${x} ${y2}A${n(cw)} ${n(ch)} 0 0 1 ${x2} ${y}L${x2} ${y2}Z`, fg));
      else if (shape === 2) parts.push(path(`M${x} ${y}L${x2} ${y2}L${x} ${y2}Z`, fg));
      else if (shape === 3)
        parts.push(path(`M${x} ${y2}A${n(cw / 2)} ${n(ch / 2)} 0 0 1 ${x2} ${y2}Z`, fg));
    }
  }
  return art("Geometric composition", w, h, parts);
}

export function concentric(size = 600, count = 9): Art {
  const c = size / 2;
  return art(
    "Concentric circles",
    size,
    size,
    Array.from({ length: count }, (_, i) =>
      disc(c, c, n(c * (1 - i / count)), i % 2 ? "bg" : i % 4 === 0 ? "accent" : "pop"),
    ),
  );
}

export function blobs(): Art {
  return art("Soft shapes", 600, 600, [
    path(
      "M421 98C500 152 566 248 535 342C505 436 404 520 301 527C198 534 96 463 63 372C30 281 66 170 140 109C214 48 342 44 421 98Z",
      "accent",
      0.18,
    ),
    path(
      "M398 156C460 205 478 292 441 362C404 432 314 470 232 447C150 424 108 343 128 264C148 185 214 121 288 115C330 111 364 129 398 156Z",
      "accent",
    ),
    disc(446, 138, 48, "pop"),
    disc(132, 452, 30, "text"),
    ring(300, 300, 270, "text", 2, 0.25),
  ]);
}

export function bottle(): Art {
  return art("Product bottle", 320, 560, [
    { oval: [160, 532, 130, 20], fill: "text", opacity: 0.14 },
    box(122, 20, 76, 62, "text", 10),
    box(134, 78, 52, 34, "muted"),
    path(
      "M134 108C134 140 70 150 70 214L70 494C70 516 86 530 108 530L212 530C234 530 250 516 250 494L250 214C250 150 186 140 186 108Z",
      "accent",
    ),
    box(70, 270, 180, 170, "bg"),
    disc(160, 330, 34, "pop"),
    box(108, 384, 104, 10, "text", 5),
    box(126, 404, 68, 8, "muted", 4),
    path(
      "M90 216C92 180 116 164 136 152L136 160C118 174 104 192 102 224L102 500L90 494Z",
      "bg",
      0.35,
    ),
  ]);
}

export function cup(): Art {
  return art("Cup of coffee", 480, 460, [
    { oval: [216, 424, 190, 26], fill: "text", opacity: 0.14 },
    line("M170 118C150 90 196 72 176 40", "muted", 10, 0.6),
    line("M236 122C214 88 266 70 244 28", "muted", 10, 0.6),
    line("M302 118C282 90 328 72 308 40", "muted", 10, 0.6),
    line("M366 214C440 204 452 318 352 326", "accent", 30),
    path(
      "M70 160L382 160L364 336C356 386 312 420 262 420L190 420C140 420 96 386 88 336Z",
      "accent",
    ),
    { oval: [226, 160, 156, 28], fill: "bg" },
    { oval: [226, 164, 136, 20], fill: "text" },
    line("M160 164C188 150 208 176 236 162S282 158 290 166", "pop", 5),
    path(
      "M180 262C180 226 226 226 228 254C230 226 276 226 276 262C276 296 228 322 228 322S180 296 180 262Z",
      "bg",
      0.9,
    ),
  ]);
}

export function bowl(): Art {
  return art("Fresh bowl", 520, 420, [
    { oval: [260, 388, 190, 22], fill: "text", opacity: 0.14 },
    path(
      "M120 200C90 150 130 96 184 112C192 64 268 60 288 104C330 72 400 96 392 152C440 150 452 208 420 224Z",
      "pop",
    ),
    disc(170, 176, 34, "accent"),
    disc(346, 168, 40, "accent"),
    disc(346, 168, 14, "bg"),
    disc(170, 176, 10, "bg"),
    { oval: [262, 156, 56, 34], fill: "surface" },
    disc(262, 156, 17, "accent"),
    path("M236 96C250 50 306 40 330 62C310 100 264 112 236 96Z", "text"),
    path("M60 214L460 214C452 312 372 380 260 380C148 380 68 312 60 214Z", "text"),
    box(60, 202, 400, 20, "accent", 10),
    ...[130, 200, 270, 340].map((x) => line(`M${x} 268q18 18 36 0`, "bg", 6, 0.5)),
  ]);
}

export function burger(): Art {
  return art("Burger", 480, 400, [
    { oval: [240, 372, 190, 18], fill: "text", opacity: 0.14 },
    path("M70 150C70 78 150 40 240 40S410 78 410 150Z", "pop"),
    ...[
      [150, 96],
      [206, 70],
      [268, 92],
      [318, 74],
      [352, 116],
      [120, 126],
    ].map(([x, y]) => ({
      oval: [x!, y!, 9, 5] as [number, number, number, number],
      fill: "bg" as const,
    })),
    path(
      "M62 166L418 166L404 190C370 210 350 176 314 192C280 208 262 178 228 192C196 206 176 178 142 192C110 206 92 184 76 190Z",
      "accent",
    ),
    box(64, 204, 352, 46, "text", 22),
    path("M72 250L408 250L374 250L340 292L306 250Z", "pop", 0.85),
    box(58, 260, 364, 24, "accent", 12),
    path("M70 296L410 296C410 336 384 356 352 356L128 356C96 356 70 336 70 296Z", "pop"),
  ]);
}

export function pizza(): Art {
  const toppings: [number, number, number][] = [
    [180, 150, 26],
    [300, 176, 22],
    [236, 252, 24],
    [318, 290, 16],
    [160, 268, 18],
    [262, 110, 16],
  ];
  return art("Pizza", 440, 440, [
    disc(220, 220, 208, "pop"),
    disc(220, 220, 178, "accent"),
    disc(220, 220, 160, "surface"),
    ...toppings.map(([x, y, r]) => disc(x, y, r, "accent")),
    ...toppings.map(([x, y]) => disc(x + 36, y + 22, 9, "text")),
    line("M220 42L220 398M66 131L374 309M374 131L66 309", "pop", 6),
  ]);
}

export function produce(): Art {
  return art("Market produce", 600, 460, [
    disc(150, 270, 110, "accent"),
    path("M150 168C150 130 176 110 204 106C204 140 182 164 150 168Z", "text"),
    disc(120, 240, 18, "bg", 0.35),
    disc(320, 300, 92, "pop"),
    disc(320, 300, 66, "bg", 0.85),
    ...[0, 60, 120, 180, 240, 300].map((deg) =>
      path(`${arc(320, 300, 56, deg + 6, deg + 54)}L320 300Z`, "pop"),
    ),
    path(
      "M450 130C530 130 560 250 520 340C500 386 470 390 450 376C430 390 400 386 380 340C340 250 370 130 450 130Z",
      "text",
    ),
    line("M450 130C446 100 456 84 476 74", "text", 10),
    path("M458 96C470 66 506 62 524 74C508 102 478 108 458 96Z", "accent"),
    disc(226, 140, 44, "pop"),
    disc(280, 128, 34, "accent"),
    line("M226 96q10 -30 40 -40M280 94q-2 -22 -14 -38", "text", 6),
    { oval: [300, 412, 280, 20], fill: "text", opacity: 0.14 },
  ]);
}

export function plant(): Art {
  return art("Potted plant", 320, 440, [
    { oval: [160, 424, 100, 12], fill: "text", opacity: 0.14 },
    line(
      "M160 320C160 240 150 180 110 120M160 320C164 220 196 150 236 108M160 320C158 230 164 130 160 60",
      "text",
      6,
    ),
    path("M110 120C60 130 30 92 36 54C88 48 118 76 110 120Z", "accent"),
    path("M236 108C286 120 312 86 308 46C258 40 228 66 236 108Z", "accent"),
    path("M160 66C126 44 130 10 160 0C190 10 194 44 160 66Z", "pop"),
    path("M156 214C104 230 66 204 60 166C112 150 150 170 156 214Z", "pop"),
    path("M164 190C216 204 256 176 262 138C210 124 170 148 164 190Z", "accent", 0.75),
    path("M90 320L230 320L212 420L108 420Z", "text"),
    box(78, 306, 164, 30, "muted", 8),
  ]);
}

export function headphones(): Art {
  return art("Headphones", 480, 440, [
    { oval: [240, 414, 170, 16], fill: "text", opacity: 0.14 },
    line("M84 270C76 120 150 40 240 40S404 120 396 270", "text", 30),
    box(52, 232, 104, 156, "accent", 46),
    box(324, 232, 104, 156, "accent", 46),
    box(136, 248, 36, 124, "text", 18),
    box(308, 248, 36, 124, "text", 18),
    disc(96, 290, 16, "bg", 0.5),
  ]);
}

export function chair(): Art {
  return art("Lounge chair", 440, 420, [
    { oval: [220, 400, 180, 14], fill: "text", opacity: 0.14 },
    line("M110 300L84 394M330 300L356 394M160 300L156 372M280 300L284 372", "text", 12),
    path("M112 60C112 34 134 22 160 22L280 22C306 22 328 34 328 60L328 220L112 220Z", "accent"),
    box(70, 160, 60, 130, "pop", 30),
    box(310, 160, 60, 130, "pop", 30),
    box(96, 214, 248, 92, "accent", 30),
    line("M150 70L290 70M150 118L290 118", "bg", 5, 0.45),
  ]);
}

export function house(): Art {
  return art("House", 560, 440, [
    disc(448, 92, 52, "pop"),
    path("M0 392C120 350 220 372 300 384S480 352 560 376L560 440L0 440Z", "accent", 0.25),
    box(120, 190, 320, 204, "surface"),
    path("M88 200L280 56L472 200Z", "accent"),
    box(360, 84, 34, 80, "text"),
    box(250, 278, 64, 116, "text", 30),
    ...[150, 344].flatMap((x) => [
      box(x, 232, 66, 66, "bg", 6),
      line(`M${x + 33} 232L${x + 33} 298M${x} 265L${x + 66} 265`, "accent", 5),
    ]),
    disc(80, 332, 40, "text"),
    box(76, 360, 8, 40, "text"),
  ]);
}

export function skyline(w = 900, h = 300, seed = 5): Art {
  const rand = random(seed);
  const parts: Part[] = [];
  let x = 0;
  let i = 0;
  while (x < w) {
    const bw = Math.min(w - x, 46 + Math.floor(rand() * 60));
    const bh = Math.floor(h * (0.28 + rand() * 0.66));
    parts.push(
      box(x, h - bh, bw - 4, bh, i % 3 === 0 ? "accent" : "text", 4, i % 3 === 2 ? 0.7 : 1),
    );
    for (let y = h - bh + 14; y < h - 20; y += 30) {
      for (let wx = x + 10; wx < x + bw - 18; wx += 20) {
        if (rand() > 0.55) parts.push(box(wx, y, 8, 12, i % 3 === 0 ? "onAccent" : "bg", 1, 0.8));
      }
    }
    x += bw;
    i++;
  }
  return art("City skyline", w, h, parts);
}

/** A head-and-shoulders portrait made of flat shapes. `variant` picks hair and clothing. */
export function avatar(variant = 0): Art {
  const skins: [Ink, number][] = [
    ["pop", 0.45],
    ["pop", 0.75],
    ["accent", 0.35],
    ["muted", 0.45],
  ];
  const [skin, tone] = skins[variant % 4]!;
  const hair = [
    "M48 58C40 20 66 10 90 14C118 18 122 40 112 62C104 40 84 38 70 36C62 46 56 54 48 58Z",
    "M42 80C30 34 56 10 82 12C112 14 128 40 116 84L106 82C114 52 96 34 80 34C64 34 50 52 52 82Z",
    "M46 48C50 14 110 10 114 50C96 36 64 36 46 48Z",
    "M50 56C34 44 44 22 60 24C60 6 92 4 98 20C118 14 126 38 110 56C104 34 60 34 50 56Z",
  ][variant % 4]!;
  return art("Portrait", 160, 160, [
    box(0, 0, 160, 160, variant % 2 ? "pop" : "accent", 80, 0.22),
    path(
      "M22 150C28 112 52 100 80 100S132 112 138 150C122 156 102 160 80 160S38 156 22 150Z",
      variant % 2 ? "accent" : "text",
    ),
    box(68, 82, 24, 30, "surface", 10),
    { rect: [68, 82, 24, 30, 10], fill: skin, opacity: tone },
    disc(80, 60, 34, "surface"),
    disc(80, 60, 34, skin, tone),
    path(hair, "text"),
    disc(68, 62, 3.2, "text"),
    disc(92, 62, 3.2, "text"),
    line("M70 76q10 8 20 0", "text", 3),
  ]);
}

export function mapRoute(w = 390, h = 420): Art {
  const x = (f: number) => n(w * f);
  const y = (f: number) => n(h * f);
  return art("Route map", w, h, [
    box(0, 0, w, h, "surface"),
    ...[0.18, 0.42, 0.66, 0.88].map((f) => line(`M0 ${y(f)}L${w} ${y(f - 0.08)}`, "bg", 14)),
    ...[0.2, 0.52, 0.8].map((f) => line(`M${x(f)} 0L${x(f + 0.06)} ${h}`, "bg", 14)),
    box(x(0.56), y(0.1), x(0.18), y(0.14), "accent", 12, 0.18),
    box(x(0.06), y(0.7), x(0.2), y(0.18), "pop", 12, 0.2),
    line(
      `M${x(0.2)} ${y(0.78)}C${x(0.24)} ${y(0.52)} ${x(0.5)} ${y(0.62)} ${x(0.52)} ${y(0.44)}S${x(0.76)} ${y(0.36)} ${x(0.78)} ${y(0.2)}`,
      "accent",
      6,
    ),
    disc(x(0.2), y(0.78), 11, "text"),
    disc(x(0.2), y(0.78), 4, "bg"),
    disc(x(0.78), y(0.2), 16, "accent"),
    disc(x(0.78), y(0.2), 6, "onAccent"),
    disc(x(0.52), y(0.44), 13, "text"),
    disc(x(0.52), y(0.44), 5, "pop"),
  ]);
}

export function payCard(): Art {
  return art("Payment card", 343, 208, [
    box(0, 0, 343, 208, "accent", 20),
    path("M343 40C270 60 250 150 180 208L323 208C334 208 343 199 343 188Z", "text", 0.22),
    disc(300, 44, 70, "onAccent", 0.1),
    box(28, 74, 44, 32, "onAccent", 7, 0.9),
    line("M28 90L72 90M50 74L50 106", "accent", 2),
    ...[0, 1, 2, 3].flatMap((g) =>
      [0, 1, 2, 3].map((i) => disc(34 + g * 74 + i * 13, 140, 3.6, "onAccent")),
    ),
    box(28, 168, 96, 8, "onAccent", 4, 0.75),
    box(154, 168, 44, 8, "onAccent", 4, 0.75),
    disc(286, 174, 17, "onAccent", 0.85),
    disc(308, 174, 17, "onAccent", 0.45),
  ]);
}

export function codeWindow(w = 640, h = 440): Art {
  const inks: Ink[] = ["accent", "pop", "onAccent", "muted"];
  const rand = random(11);
  const parts: Part[] = [
    box(0, 0, w, h, "text", 18),
    disc(30, 30, 8, "accent"),
    disc(56, 30, 8, "pop"),
    disc(82, 30, 8, "muted"),
    line(`M0 58L${w} 58`, "muted", 1, 0.5),
  ];
  for (let row = 0, y = 86; y < h - 28; row++, y += 32) {
    let x = 30 + [0, 28, 56, 56, 28][row % 5]!;
    for (let k = 0; k < 3 && x < w - 90; k++) {
      const len = 30 + Math.floor(rand() * 110);
      parts.push(box(x, y, Math.min(len, w - 40 - x), 12, inks[Math.floor(rand() * 4)]!, 6));
      x += len + 14;
    }
  }
  return art("Code window", w, h, parts);
}

export function phoneMock(): Art {
  return art("Phone app screen", 320, 640, [
    box(0, 0, 320, 640, "text", 46),
    box(12, 12, 296, 616, "bg", 36),
    box(114, 24, 92, 24, "text", 12),
    box(36, 76, 130, 14, "muted", 7),
    box(36, 102, 200, 24, "text", 8),
    box(32, 150, 256, 156, "accent", 22),
    box(54, 176, 92, 10, "onAccent", 5, 0.8),
    box(54, 200, 150, 30, "onAccent", 8),
    line("M54 280C90 250 110 286 146 262S214 270 262 238", "onAccent", 5),
    ...[0, 1, 2].flatMap((i) => [
      box(32, 330 + i * 76, 256, 62, "surface", 16),
      disc(66, 361 + i * 76, 18, i === 1 ? "pop" : "accent"),
      box(96, 348 + i * 76, 112, 10, "text", 5),
      box(96, 368 + i * 76, 76, 8, "muted", 4),
      box(236, 354 + i * 76, 36, 12, "text", 6),
    ]),
    box(32, 570, 256, 42, "surface", 21),
    ...[0, 1, 2, 3].map((i) => disc(70 + i * 60, 591, 8, i === 0 ? "accent" : "muted")),
  ]);
}

export function dashboardMock(w = 960, h = 600): Art {
  const chart = lineChart([14, 22, 19, 31, 28, 44, 39, 58], 440, 190);
  const shift = (part: Part, dx: number, dy: number): Part => {
    if (!("d" in part)) {
      if ("oval" in part) {
        const [cx, cy, rx, ry] = part.oval;
        return { ...part, oval: [cx + dx, cy + dy, rx, ry] };
      }
      return part;
    }
    // Chart paths only use absolute M, C and L commands, so every pair is a point.
    let i = 0;
    return {
      ...part,
      d: part.d.replace(/-?\d+(\.\d+)?/g, (v) => String(n(Number(v) + (i++ % 2 ? dy : dx)))),
    };
  };
  return art("Product dashboard", w, h, [
    box(0, 0, w, h, "surface", 18),
    box(0, 0, 190, h, "text", 18),
    box(28, 32, 110, 16, "bg", 8),
    ...[0, 1, 2, 3, 4].map((i) =>
      box(28, 96 + i * 46, i === 0 ? 134 : 100, 14, i === 0 ? "accent" : "muted", 7),
    ),
    ...[0, 1, 2].flatMap((i) => [
      box(220 + i * 240, 32, 220, 110, "bg", 14),
      box(240 + i * 240, 54, 80, 10, "muted", 5),
      box(240 + i * 240, 78, 120, 24, "text", 8),
      box(240 + i * 240, 116, 60, 8, i === 2 ? "pop" : "accent", 4),
    ]),
    box(220, 166, 470, 250, "bg", 14),
    ...chart.parts.map((p) => shift(p, 235, 200)),
    box(712, 166, 208, 250, "bg", 14),
    line(arc(816, 291, 62, 0, 184), "accent", 22),
    line(arc(816, 291, 62, 188, 292), "pop", 22),
    line(arc(816, 291, 62, 296, 356), "text", 22),
    box(220, 440, 700, 130, "bg", 14),
    ...[0, 1, 2].flatMap((i) => [
      disc(248, 470 + i * 34, 9, i === 1 ? "pop" : "accent"),
      box(270, 465 + i * 34, 180, 10, "text", 5),
      box(520, 465 + i * 34, 110, 10, "muted", 5),
      box(820, 465 + i * 34, 70, 10, "border", 5),
    ]),
  ]);
}

export function seal(): Art {
  const points = Array.from({ length: 48 }, (_, i) => {
    const a = (Math.PI * i) / 24;
    const r = i % 2 ? 88 : 100;
    return `${i ? "L" : "M"}${n(100 + r * Math.cos(a))} ${n(100 + r * Math.sin(a))}`;
  }).join("");
  return art("Award seal", 200, 270, [
    path("M58 150L30 264L66 244L92 268L104 170Z", "pop"),
    path("M142 150L170 264L134 244L108 268L96 170Z", "pop"),
    path(`${points}Z`, "accent"),
    ring(100, 100, 66, "onAccent", 3),
    path("M100 56L112 86L144 88L119 108L127 140L100 122L73 140L81 108L56 88L88 86Z", "onAccent"),
  ]);
}

export function quoteMarks(): Art {
  const mark = (x: number) =>
    path(
      `M${x} 150C${x} 70 ${x + 40} 20 ${x + 100} 0L${x + 112} 28C${x + 74} 44 ${x + 56} 68 ${x + 52} 92L${x + 100} 92L${x + 100} 180L${x} 180Z`,
      "accent",
    );
  return art("Quotation marks", 260, 180, [mark(0), mark(140)]);
}

export function burst(size = 400, points = 20): Art {
  const c = size / 2;
  const d = Array.from({ length: points * 2 }, (_, i) => {
    const a = (Math.PI * i) / points;
    const r = i % 2 ? c * 0.84 : c;
    return `${i ? "L" : "M"}${n(c + r * Math.cos(a))} ${n(c + r * Math.sin(a))}`;
  }).join("");
  return art("Sale burst", size, size, [path(`${d}Z`, "pop")]);
}

export function dots(cols = 12, rows = 12, gap = 24, ink: Ink = "accent"): Art {
  return art(
    "Dot grid",
    cols * gap,
    rows * gap,
    Array.from({ length: cols * rows }, (_, i) =>
      disc((i % cols) * gap + gap / 2, Math.floor(i / cols) * gap + gap / 2, gap * 0.11, ink),
    ),
  );
}

export function stripes(w = 600, h = 120, ink: Ink = "accent"): Art {
  const step = h / 2;
  const parts: Part[] = [];
  for (let x = -h; x < w; x += step) {
    parts.push(path(`M${x} ${h}L${x + h} 0L${x + h + step / 2} 0L${x + step / 2} ${h}Z`, ink));
  }
  return art("Stripes", w, h, parts);
}

export function arches(w = 600, h = 400): Art {
  const inks: Ink[] = ["accent", "pop", "text"];
  const bw = w / 3;
  return art(
    "Arches",
    w,
    h,
    inks.flatMap((ink, i) => {
      const top = h * [0.18, 0, 0.3][i]!;
      const x = i * bw;
      const r = bw / 2 - 8;
      return [
        path(
          `M${n(x + 8)} ${h}L${n(x + 8)} ${n(top + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + 8 + 2 * r)} ${n(top + r)}L${n(x + 8 + 2 * r)} ${h}Z`,
          ink,
        ),
        disc(n(x + bw / 2), n(top + r), n(r * 0.42), i === 2 ? "pop" : "bg"),
      ];
    }),
  );
}

export function squiggle(ink: Ink = "accent"): Art {
  return art("Squiggle", 200, 28, [line("M4 14Q24 -6 49 14T99 14T149 14T196 14", ink, 6)]);
}

export function wireImage(w = 320, h = 200): Art {
  return art("Image placeholder", w, h, [
    box(1, 1, w - 2, h - 2, "surface", 8),
    { rect: [1, 1, w - 2, h - 2, 8], stroke: "muted", sw: 2 },
    line(`M1 1L${w - 1} ${h - 1}M${w - 1} 1L1 ${h - 1}`, "border", 2),
  ]);
}

/** Flat fill behind content: a rectangle, pill, circle or slant that can be moved and recoloured. */
export const plate = (ink: Ink, w: number, h: number, radius = 0, opacity?: number): Art =>
  art("Shape", w, h, [box(0, 0, w, h, ink, radius, opacity)]);
export const dot = (ink: Ink, size = 100, opacity?: number): Art =>
  art("Circle", size, size, [disc(size / 2, size / 2, size / 2, ink, opacity)]);
export const hoop = (ink: Ink, size = 100, sw = 4, opacity?: number): Art =>
  art("Ring", size, size, [ring(size / 2, size / 2, size / 2 - sw, ink, sw, opacity)]);
export const poly = (
  name: string,
  w: number,
  h: number,
  d: string,
  ink: Ink,
  opacity?: number,
): Art => art(name, w, h, [path(d, ink, opacity)]);
