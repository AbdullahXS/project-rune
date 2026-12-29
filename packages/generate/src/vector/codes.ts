/** Codes that a camera reads. The words stay in the recipe, so a placed code can be opened and changed. */
import { encode } from "uqr";
import { type Drawing, n, type Point } from "../draw.ts";
import { choice, text, toggle, type VectorGenerator } from "../types.ts";
import { drawing } from "./patterns.ts";

/** Modules left empty around the code; readers ask for four. */
const QUIET = 4;
const EYE = 7;
/** `QrCodeDataType.Alignment` of the encoder. */
const ALIGNMENT = 4;

/** Whether the module belongs to one of the three large squares in the corners. */
const inEye = (x: number, y: number, size: number) =>
  (x < EYE && y < EYE) || (x >= size - EYE && y < EYE) || (x < EYE && y >= size - EYE);

export interface Modules {
  data: boolean[][];
  /** The small square that tells a reader how the code is bent: one, or a grid of them in long codes. */
  aim: (x: number, y: number) => boolean;
}

/** The modules of a code without its margin, with room for a mark in the middle when it is asked for. */
export function qrModules(words: string, safety: string, middle: boolean): Modules {
  const ecc = middle ? "H" : (["L", "M", "Q", "H"] as const).find((l) => l === safety);
  const { data, size, types } = encode(words, { ecc: ecc ?? "M", border: 0, boostEcc: true });
  const aim = (x: number, y: number) => types[y]?.[x] === ALIGNMENT;
  if (!middle) return { data, aim };
  // About a twentieth of the area: far less than the highest safety can make up for.
  const room = Math.max(3, Math.floor((size * 0.22 - 1) / 2) * 2 + 1);
  const from = (size - room) / 2;
  const free = (v: number) => v >= from && v < from + room;
  return { data: data.map((row, y) => row.map((on, x) => on && !(free(x) && free(y)))), aim };
}

/** Outlines of all modules that touch along an edge, so that no hair lines show between them. */
export function outlines(on: (x: number, y: number) => boolean, size: number): Point[][] {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && on(x, y);
  const key = (x: number, y: number) => y * (size + 1) + x;
  /** Every edge between dark and light, by where it starts; dark lies to its right. */
  const edges = new Map<number, Point[]>();
  const add = (x: number, y: number, dx: number, dy: number) => {
    const list = edges.get(key(x, y)) ?? [];
    list.push([dx, dy]);
    edges.set(key(x, y), list);
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (!at(x, y)) continue;
      if (!at(x, y - 1)) add(x, y, 1, 0);
      if (!at(x + 1, y)) add(x + 1, y, 0, 1);
      if (!at(x, y + 1)) add(x + 1, y + 1, -1, 0);
      if (!at(x - 1, y)) add(x, y + 1, 0, -1);
    }
  const out: Point[][] = [];
  for (const [start, first] of edges) {
    while (first.length > 0) {
      let [x, y] = [start % (size + 1), Math.floor(start / (size + 1))];
      let [dx, dy] = first.pop() as Point;
      const loop: Point[] = [];
      const [x0, y0, dx0, dy0] = [x, y, dx, dy];
      for (;;) {
        x += dx;
        y += dy;
        if (x === x0 && y === y0) break;
        const next = edges.get(key(x, y)) as Point[];
        // Where two modules only touch at a corner, the outline stays with its own module.
        const right = next.findIndex(([ex, ey]) => ex === -dy && ey === dx);
        const [ex, ey] = next.splice(right >= 0 ? right : next.length - 1, 1)[0] as Point;
        if (ex !== dx || ey !== dy) loop.push([x, y]);
        [dx, dy] = [ex, ey];
      }
      if (dx !== dx0 || dy !== dy0) loop.push([x0, y0]);
      out.push(loop);
    }
  }
  return out;
}

/** A closed outline whose corners are rounded by up to `round` modules. */
function outline(points: readonly Point[], round: number, k: number, left: number, top: number) {
  const put = (x: number, y: number) => `${n(left + x * k)} ${n(top + y * k)}`;
  if (round <= 0) return `M${points.map(([x, y]) => put(x, y)).join("L")}Z`;
  const parts = points.map(([x, y], i) => {
    const [a, b] = [points.at(i - 1) as Point, points[(i + 1) % points.length] as Point];
    const near = ([px, py]: Point): Point => {
      const far = Math.hypot(px - x, py - y);
      const r = Math.min(round, far / 2) / far;
      return [x + (px - x) * r, y + (py - y) * r];
    };
    const [p, q] = [near(a), near(b)];
    return `${put(...p)}Q${put(x, y)} ${put(...q)}`;
  });
  return `M${parts.join("L")}Z`;
}

const qr: VectorGenerator = {
  id: "qr-code",
  version: 1,
  label: "QR code",
  category: "Codes",
  kind: "vector",
  settings: [
    text("words", "Address or words", "https://example.com", 200),
    choice("modules", "Squares", [
      ["square", "Square"],
      ["soft", "Soft"],
      ["dots", "Dots"],
    ]),
    choice("eyes", "Corners", [
      ["square", "Square"],
      ["round", "Round"],
    ]),
    choice(
      "safety",
      "Still readable when damaged",
      [
        ["L", "A little"],
        ["M", "Usual"],
        ["Q", "More"],
        ["H", "Most"],
      ],
      "M",
    ),
    toggle("middle", "Room for a mark in the middle", false),
    toggle("ground", "Ground colour", true),
  ],
  colors: ["#FFFFFF", "#111111"],
  draw(input) {
    const d: Drawing = drawing(input);
    const { settings } = input;
    d.ground(settings.ground === true);
    const { data, aim } = qrModules(
      String(settings.words),
      String(settings.safety),
      settings.middle === true,
    );
    const size = data.length;
    const k = Math.min(d.width, d.height) / (size + QUIET * 2);
    const left = (d.width - size * k) / 2;
    const top = (d.height - size * k) / 2;
    const ink = { fill: d.ink(0) };
    const body = (x: number, y: number) => data[y]?.[x] === true && !inEye(x, y, size);
    if (settings.modules === "dots") {
      const r = n(k * 0.46);
      let path = "";
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++)
          if (body(x, y) && !aim(x, y))
            path += `M${n(left + (x + 0.5) * k - r)} ${n(top + (y + 0.5) * k)}a${r} ${r} 0 1 1 ${n(r * 2)} 0a${r} ${r} 0 1 1 ${n(-r * 2)} 0Z`;
      // Readers find their way by these, so they stay whole.
      for (const loop of outlines((x, y) => body(x, y) && aim(x, y), size))
        path += outline(loop, settings.eyes === "round" ? 0.5 : 0, k, left, top);
      d.path(path, ink, "Code");
    } else {
      const round = settings.modules === "soft" ? 0.4 : 0;
      d.path(
        outlines(body, size)
          .map((loop) => outline(loop, round, k, left, top))
          .join(""),
        ink,
        "Code",
      );
    }
    const box = (x: number, y: number, side: number, round: number, back = false) => {
      const corners: Point[] = [
        [x, y],
        [x + side, y],
        [x + side, y + side],
        [x, y + side],
      ];
      return outline(back ? corners.reverse() : corners, round, k, left, top);
    };
    const round = settings.eyes === "round" ? 1 : 0;
    for (const [x, y] of [
      [0, 0],
      [size - EYE, 0],
      [0, size - EYE],
    ] as Point[])
      d.path(
        box(x, y, EYE, round * 2.6) +
          box(x + 1, y + 1, EYE - 2, round * 1.8, true) +
          box(x + 2, y + 2, EYE - 4, round * 1.2),
        ink,
        "Corner",
      );
    return d;
  },
};

export const CODES: VectorGenerator[] = [qr];
