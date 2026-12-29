/** Two pictures of places, drawn with the colours of a palette: mountains by day, a quay at night. */
import { type Art, at, dice, type Ink, type Part } from "./art.ts";

const n = (v: number) => Math.round(v * 10) / 10;
type P = [x: number, y: number];
const poly = (points: readonly P[]) => `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`;
const between = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** A summit with a side in the light, a side in the shade and snow that runs down the gullies. */
function summit(top: P, left: P, right: P, snow: number): Part[] {
  const foot: P = [top[0] + (right[0] - top[0]) * 0.22, Math.max(left[1], right[1]) * 1.08];
  const ridge = [0, 0.16, 0.3, 0.46, 0.64, 1].map((t, i): P => {
    const [x, y] = between(top, foot, t);
    return [x + (i % 2 ? 1 : -0.5) * (right[0] - left[0]) * 0.035 * (t === 1 ? 0 : 1), y];
  });
  const l = between(top, left, snow);
  const r = between(top, right, snow * 0.86);
  const w = r[0] - l[0];
  const h = l[1] - top[1];
  const whole = poly([top, right, [right[0], foot[1]], [left[0], foot[1]], left]);
  return [
    // What lies behind does not shine through.
    { d: whole, fill: "bg" },
    { d: whole, fill: "accent", opacity: 0.55 },
    { d: poly([...ridge, right]), fill: "accent", opacity: 0.6 },
    {
      d: poly([
        top,
        r,
        [l[0] + w * 0.84, l[1] - h * 0.02],
        [l[0] + w * 0.74, l[1] + h * 0.24],
        [l[0] + w * 0.6, l[1] - h * 0.14],
        [l[0] + w * 0.46, l[1] + h * 0.34],
        [l[0] + w * 0.32, l[1] - h * 0.06],
        [l[0] + w * 0.18, l[1] + h * 0.14],
        l,
      ]),
      fill: "surface",
    },
    {
      d: poly([
        top,
        r,
        [l[0] + w * 0.84, l[1] - h * 0.02],
        [l[0] + w * 0.74, l[1] + h * 0.24],
        [l[0] + w * 0.62, l[1] - h * 0.1],
        [l[0] + w * 0.56, top[1] + h * 0.4],
      ]),
      fill: "accent",
      opacity: 0.22,
    },
  ];
}

const fir = (x: number, y: number, h: number, fill: Ink, opacity = 1): Part => ({
  d: poly([
    [x, y - h],
    [x + h * 0.15, y - h * 0.62],
    [x + h * 0.08, y - h * 0.62],
    [x + h * 0.21, y - h * 0.3],
    [x + h * 0.11, y - h * 0.3],
    [x + h * 0.27, y],
    [x - h * 0.27, y],
    [x - h * 0.11, y - h * 0.3],
    [x - h * 0.21, y - h * 0.3],
    [x - h * 0.08, y - h * 0.62],
    [x - h * 0.15, y - h * 0.62],
  ]),
  fill,
  opacity,
});

/** Morning over a valley: sun behind the range, fog at its feet, one hut that is awake. */
export function mountains(w = 800, h = 600): Art {
  const rand = dice(23);
  const X = (f: number) => w * f;
  const Y = (f: number) => h * f;
  const sun = Math.min(h * 0.15, w * 0.13);
  // The wooded hill as a curve that trees can stand on.
  const hill = (f: number) => 0.735 + 0.045 * Math.sin(f * 5.2 + 0.6) - 0.05 * f;
  const front = (f: number) => 0.9 - 0.07 * Math.sin(f * 3.1 + 0.2) + 0.05 * f;
  const edge = (of: (f: number) => number) =>
    poly([...Array.from({ length: 33 }, (_, i): P => [X(i / 32), Y(of(i / 32))]), [w, h], [0, h]]);
  const u = Math.min(w, h * 1.3) / 100;
  const cx = X(0.63);
  const cy = Y(front(0.63)) + u * 0.6;
  const woods: Part[] = [];
  const many = Math.round(w / (u * 2.3));
  for (let i = 0; i <= many; i++) {
    const f = i / many + rand(-0.008, 0.008);
    const thin = Math.abs(f - 0.36) < 0.09;
    if (thin && rand() > 0.25) continue;
    woods.push(fir(X(f), Y(hill(f)) + u * 1.4, u * rand(4.4, 8.6), "accent"));
  }
  const near: Part[] = [];
  for (const [f, size] of [
    [0.015, 21],
    [0.065, 15],
    [0.115, 18],
    [0.16, 10],
    [0.86, 11],
    [0.905, 17],
    [0.955, 24],
    [1, 16],
  ] as const)
    near.push(fir(X(f), Y(front(Math.min(1, f))) + u * 2, u * size, "text"));
  return {
    name: "Mountain landscape",
    width: w,
    height: h,
    parts: [
      { rect: [0, 0, w, h], fill: "accent", opacity: 0.1 },
      { oval: [X(0.72), Y(0.3), n(sun * 1.9), n(sun * 1.9)], fill: "pop", opacity: 0.12 },
      { oval: [X(0.72), Y(0.3), n(sun * 1.42), n(sun * 1.42)], fill: "pop", opacity: 0.16 },
      { oval: [X(0.72), Y(0.3), n(sun), n(sun)], fill: "pop" },
      ...(["bg", "accent"] as const).map(
        (fill): Part => ({
          d: poly([
            [0, Y(0.56)],
            [X(0.09), Y(0.47)],
            [X(0.16), Y(0.52)],
            [X(0.3), Y(0.42)],
            [X(0.47), Y(0.5)],
            [X(0.58), Y(0.43)],
            [X(0.7), Y(0.49)],
            [X(0.8), Y(0.44)],
            [w, Y(0.53)],
            [w, Y(0.8)],
            [0, Y(0.8)],
          ]),
          fill,
          opacity: fill === "bg" ? 1 : 0.26,
        }),
      ),
      ...summit([X(0.94), Y(0.43)], [X(0.7), Y(0.72)], [X(1.2), Y(0.74)], 0.22).slice(0, 3),
      ...summit([X(0.55), Y(0.4)], [X(0.36), Y(0.72)], [X(0.84), Y(0.74)], 0.26),
      ...summit([X(0.24), Y(0.32)], [X(-0.1), Y(0.72)], [X(0.52), Y(0.74)], 0.3),
      { rect: [X(-0.05), Y(0.63), X(0.62), Y(0.036), Y(0.018)], fill: "surface", opacity: 0.5 },
      { rect: [X(0.4), Y(0.665), X(0.7), Y(0.03), Y(0.015)], fill: "surface", opacity: 0.42 },
      ...woods,
      { d: edge(hill), fill: "accent" },
      {
        d: poly([
          ...Array.from({ length: 17 }, (_, i): P => [X(i / 16), Y(hill(i / 16) + 0.075)]),
          [w, h],
          [0, h],
        ]),
        fill: "text",
        opacity: 0.28,
      },
      { d: edge(front), fill: "text" },
      ...near,
      // The hut, its light on the path and its smoke.
      {
        d: poly([
          [cx - u * 3, cy],
          [cx - u * 3, cy - u * 3.4],
          [cx + u * 3, cy - u * 3.4],
          [cx + u * 3, cy],
        ]),
        fill: "text",
      },
      {
        d: poly([
          [cx - u * 4, cy - u * 3.1],
          [cx, cy - u * 6.4],
          [cx + u * 4, cy - u * 3.1],
        ]),
        fill: "text",
      },
      { rect: [n(cx + u * 1.3), n(cy - u * 6.4), n(u * 0.9), n(u * 2.4)], fill: "text" },
      { rect: [n(cx - u * 1.8), n(cy - u * 2.7), n(u * 1.5), n(u * 1.5)], fill: "pop" },
      { rect: [n(cx + u * 0.5), n(cy - u * 2.7), n(u * 1.5), n(u * 1.5)], fill: "pop" },
      {
        d: `M${n(cx + u * 1.8)} ${n(cy - u * 7.4)}C${n(cx + u * 4)} ${n(cy - u * 9.4)} ${n(cx - u * 0.4)} ${n(cy - u * 11)} ${n(cx + u * 2.4)} ${n(cy - u * 14)}`,
        stroke: "surface",
        sw: n(u * 0.7),
        opacity: 0.8,
      },
      ...[
        [0.5, 0.31, 2.6],
        [0.545, 0.34, 2],
        [0.47, 0.355, 1.7],
      ].map(
        ([fx = 0, fy = 0, s = 1]): Part => ({
          d: `M${n(X(fx) - u * s)} ${n(Y(fy) - u * s * 0.35)}Q${n(X(fx) - u * s * 0.4)} ${n(Y(fy) - u * s * 0.6)} ${n(X(fx))} ${n(Y(fy))}Q${n(X(fx) + u * s * 0.4)} ${n(Y(fy) - u * s * 0.6)} ${n(X(fx) + u * s)} ${n(Y(fy) - u * s * 0.35)}`,
          stroke: "text",
          sw: n(u * 0.4),
        }),
      ),
    ],
  };
}

/** The same part in a drawing that is `k` times as large. */
const scaled =
  (k: number) =>
  (p: Part): Part =>
    k === 1
      ? p
      : {
          ...p,
          at: {
            x: (p.at?.x ?? 0) * k,
            y: (p.at?.y ?? 0) * k,
            rotate: p.at?.rotate ?? 0,
            scaleX: (p.at?.scaleX ?? 1) * k,
            scaleY: (p.at?.scaleY ?? 1) * k,
          },
        };

/** One narrow house with its foot at 0 | 0: a gable, windows of which some are lit, a door. */
function house(
  w: number,
  h: number,
  gable: number,
  wall: Ink,
  dark: Ink,
  lit: Ink,
  rand: (from?: number, to?: number) => number,
): Part[] {
  const top = -h;
  const g = w * 0.62;
  const shape: P[] =
    gable === 0
      ? [
          [0, top],
          [w * 0.16, top],
          [w * 0.16, top - g * 0.3],
          [w * 0.32, top - g * 0.3],
          [w * 0.32, top - g * 0.62],
          [w * 0.42, top - g * 0.62],
          [w * 0.42, top - g * 0.86],
          [w * 0.58, top - g * 0.86],
          [w * 0.58, top - g * 0.62],
          [w * 0.68, top - g * 0.62],
          [w * 0.68, top - g * 0.3],
          [w * 0.84, top - g * 0.3],
          [w * 0.84, top],
          [w, top],
        ]
      : gable === 1
        ? [
            [0, top],
            [w * 0.5, top - g * 0.9],
            [w, top],
          ]
        : gable === 2
          ? [
              [w * -0.05, top],
              [w * -0.05, top - g * 0.16],
              [w * 1.05, top - g * 0.16],
              [w * 1.05, top],
            ]
          : [
              [0, top],
              [w * 0.14, top - g * 0.12],
              [w * 0.24, top - g * 0.62],
              [w * 0.5, top - g * 0.86],
              [w * 0.76, top - g * 0.62],
              [w * 0.86, top - g * 0.12],
              [w, top],
            ];
  const parts: Part[] = [{ d: poly([[0, 0], [0, top], ...shape, [w, top], [w, 0]]), fill: wall }];
  const cols = w > 62 ? 3 : 2;
  const rows = Math.max(2, Math.round((h - 34) / 34));
  const pane = (w * 0.72) / cols - 5;
  const step = (h - 40) / rows;
  for (let row = 0; row < rows; row++)
    for (let c = 0; c < cols; c++) {
      const x = w * 0.14 + c * ((w * 0.72 + 5) / cols);
      const y = top + 10 + row * step;
      const on = rand() > 0.56;
      const tall = Math.min(step * 0.66, pane * 1.7);
      parts.push({ rect: [n(x), n(y), n(pane), n(tall), 1.5], fill: on ? lit : dark });
      parts.push({
        d: `M${n(x + pane / 2)} ${n(y)}V${n(y + tall)}M${n(x)} ${n(y + tall * 0.42)}H${n(x + pane)}`,
        stroke: wall,
        sw: 1.6,
      });
    }
  if (gable !== 2)
    parts.push({
      oval: [n(w / 2), n(top - g * 0.28), n(w * 0.075), n(w * 0.075)],
      fill: rand() > 0.5 ? lit : dark,
    });
  const door = w * (rand() > 0.5 ? 0.18 : 0.58);
  parts.push(
    { d: `M${n(door)} 0V-20Q${n(door)} -27 ${n(door + 8)} -27T${n(door + 16)} -20V0Z`, fill: dark },
    { rect: [0, -31, n(w), 2], fill: dark, opacity: 0.35 },
  );
  return parts;
}

/** Merchants' houses along a quay, the same houses once more in the water. */
export function quay(w = 900, h = 600): Art {
  const rand = dice(41);
  const k = h / 600;
  const wide = w / k;
  const line = 432;
  const sizes: [Ink, Ink, Ink][] = [
    ["accent", "bg", "surface"],
    ["border", "bg", "accent"],
    ["pop", "bg", "accent"],
    ["muted", "bg", "accent"],
    ["text", "bg", "pop"],
    ["border", "bg", "accent"],
  ];
  const row: Part[] = [];
  const far: Part[] = [];
  let x = -14;
  let i = 0;
  while (x < wide) {
    const hw = rand(50, 82);
    const hh = rand(128, 226);
    const [wall, dark, lit] = sizes[i % sizes.length] as [Ink, Ink, Ink];
    // Lit panes have to differ from the wall in every palette.
    row.push(
      ...at(
        house(hw, hh, (i * 3 + 1) % 4, wall, dark, lit === "surface" ? "text" : lit, rand),
        n(x),
        line,
      ),
    );
    x += hw + 1.5;
    i++;
  }
  for (let fx = -20, j = 0; fx < wide; j++) {
    const fw = rand(60, 130);
    const fh = rand(190, 262);
    far.push({ rect: [n(fx), n(line - fh), n(fw), n(fh)], fill: "surface" });
    if (j % 4 === 2)
      far.push({
        d: poly([
          [fx + 18, line - fh],
          [fx + 18, line - fh - 46],
          [fx + 30, line - fh - 106],
          [fx + 42, line - fh - 46],
          [fx + 42, line - fh],
        ]),
        fill: "surface",
      });
    fx += fw;
  }
  const mx = wide * 0.7;
  const stars = Array.from({ length: Math.round(wide / 24) }, (): Part => {
    const r = rand(0.9, 2.1);
    return { oval: [n(rand(0, wide)), n(rand(10, 190)), n(r), n(r)], fill: "pop", opacity: 0.75 };
  });
  const ripples = Array.from({ length: 30 }, (_, j): Part => {
    const y = line + 12 + j * 5.4;
    const long = rand(60, 260);
    return {
      rect: [n(rand(-60, wide)), n(y), n(long), n(1.6 + j * 0.09), 1.5],
      fill: "bg",
      opacity: 0.85,
    };
  });
  const boat = wide * 0.3;
  const parts: Part[] = [
    { rect: [0, 0, n(wide), 600], fill: "bg" },
    ...stars,
    { oval: [n(mx), 112, 74, 74], fill: "pop", opacity: 0.16 },
    { oval: [n(mx), 112, 50, 50], fill: "pop" },
    { oval: [n(mx - 14), 100, 9, 9], fill: "bg", opacity: 0.16 },
    { oval: [n(mx + 16), 122, 13, 13], fill: "bg", opacity: 0.16 },
    { oval: [n(mx + 6), 88, 5, 5], fill: "bg", opacity: 0.16 },
    ...far,
    ...row,
    { rect: [0, line, n(wide), 168], fill: "surface" },
    // The water: every part again, upside down and fainter.
    ...row.map(
      (p): Part => ({
        ...p,
        opacity: (p.opacity ?? 1) * 0.34,
        at: { x: p.at?.x ?? 0, y: line + 6, scaleX: 1, scaleY: -0.62 },
      }),
    ),
    ...ripples,
    ...[0, 1, 2, 3, 4, 5].map(
      (j): Part => ({
        rect: [n(mx - 34 + (j % 2) * 12), n(line + 26 + j * 17), n(56 - j * 5), 4, 2],
        fill: "pop",
        opacity: 0.85,
      }),
    ),
    { rect: [0, line - 1, n(wide), 7], fill: "text" },
    // A boat with one lamp on.
    ...at(
      [
        { d: "M-74 0H70C64 20 52 28 34 28H-44C-62 28 -72 16 -74 0Z", fill: "text" },
        { d: "M-34 0V-22H18V0Z", fill: "pop" },
        { rect: [-26, -16, 11, 10, 1], fill: "accent" },
        { rect: [-9, -16, 11, 10, 1], fill: "accent" },
        { d: "M40 0V-52", stroke: "text", sw: 3 },
        { oval: [40, -54, 5, 5], fill: "accent" },
        { oval: [40, -54, 13, 13], fill: "accent", opacity: 0.25 },
        { rect: [-66, 34, 128, 4, 2], fill: "text", opacity: 0.3 },
        { rect: [-40, 43, 84, 3, 1.5], fill: "text", opacity: 0.2 },
      ],
      n(boat),
      516,
    ),
  ];
  return {
    name: "Quay at night",
    width: w,
    height: h,
    parts: parts.map(scaled(k)),
  };
}

/** A table by an open window: a jug with branches, fruit, a cup, and the sea outside. */
export function tableByWindow(w = 800, h = 600): Art {
  // Drawn on a square of 600 that is as wide as it has to be.
  const k = h / 600;
  const wide = w / k;
  const cx = wide / 2;
  const win = { x: cx - 246, y: 44, w: 214, h: 300 };
  const leaf = "M0 0C16 -26 44 -34 72 -26C62 2 32 18 0 0Z";
  const branch = (d: string, leaves: [number, number, number, number][], ink: Ink): Part[] => [
    { d, stroke: "text", sw: 4 },
    ...leaves.flatMap(([x, y, rotate, scale]) =>
      at(
        [
          { d: leaf, fill: ink },
          { d: "M4 -2C22 -14 40 -22 62 -23", stroke: "text", sw: 1.6 },
        ],
        x,
        y,
        {
          rotate,
          scale,
        },
      ),
    ),
  ];
  const lemon = (x: number, y: number, rotate: number): Part[] =>
    at(
      [
        {
          d: "M-40 0C-38 -24 -16 -30 4 -28C24 -27 34 -14 46 -4C48 -1 48 2 45 5C34 18 22 27 2 28C-18 28 -38 22 -40 0Z",
          fill: "pop",
          stroke: "text",
          sw: 3,
        },
        { d: "M-26 -6C-20 -18 -8 -21 6 -20", stroke: "surface", sw: 4, opacity: 0.8 },
      ],
      x,
      y,
      { rotate },
    );
  const half = (x: number, y: number, r: number): Part[] => [
    { oval: [x, y, r, r], fill: "pop" },
    { oval: [x, y, r * 0.86, r * 0.86], fill: "surface" },
    ...Array.from({ length: 8 }, (_, i) =>
      at(
        [
          {
            d: `M0 -3L${n(r * 0.26)} ${n(-r * 0.7)}Q0 ${n(-r * 0.84)} ${n(-r * 0.26)} ${n(-r * 0.7)}Z`,
            fill: "pop",
          },
        ],
        x,
        y,
        {
          rotate: i * 45,
        },
      ),
    ).flat(),
  ];
  const table = 418;
  const checks: Part[] = [];
  for (let i = 0; i * 44 < wide + 44; i++)
    checks.push({
      rect: [n((cx % 44) - 44 + i * 44), table + 8, 22, 200],
      fill: "accent",
      opacity: 0.16,
    });
  for (let j = 0; j < 4; j++)
    checks.push({ rect: [0, table + 30 + j * 44, n(wide), 22], fill: "accent", opacity: 0.16 });
  /** A group set down somewhere; what is turned inside it stays turned. */
  const set = (group: Part[], x: number, y: number): Part[] =>
    group.map((p) => ({ ...p, at: { ...p.at, x: n((p.at?.x ?? 0) + x), y: (p.at?.y ?? 0) + y } }));
  const cup = cx + Math.min(256, wide / 2 - 74);
  const parts: Part[] = [
    { rect: [0, 0, n(wide), 600], fill: "accent" },
    // A wallpaper of small sprigs, set like bricks.
    ...Array.from({ length: Math.ceil(wide / 58) * 7 }, (_, i): Part => {
      const per = Math.ceil(wide / 58);
      const row = Math.floor(i / per);
      return {
        d: "M0 9V-4M0 2C-7 1 -9 -5 -8 -9C-2 -8 0 -4 0 2C0 -4 2 -8 8 -9C9 -5 7 1 0 2",
        stroke: "onAccent",
        sw: 2,
        opacity: 0.22,
        at: { x: (i % per) * 58 + (row % 2 ? 29 : 0) + 10, y: 30 + row * 58 },
      };
    }),
    // The window.
    { rect: [win.x - 14, win.y - 14, win.w + 28, win.h + 28], fill: "text" },
    { rect: [win.x, win.y, win.w, win.h], fill: "bg" },
    { oval: [win.x + 146, win.y + 112, 34, 34], fill: "pop" },
    { rect: [win.x, win.y + 158, win.w, 142], fill: "accent", opacity: 0.35 },
    ...[0, 1, 2, 3].map(
      (i): Part => ({
        rect: [win.x + 118 + i * 5, win.y + 168 + i * 17, 58 - i * 10, 5, 2.5],
        fill: "pop",
      }),
    ),
    {
      d: `M${win.x} ${win.y + 158}L${win.x} ${win.y + 116}C${win.x + 30} ${win.y + 104} ${win.x + 62} ${win.y + 128} ${win.x + 96} ${win.y + 158}Z`,
      fill: "text",
    },
    {
      d: `M${win.x + 142} ${win.y + 252}h34l-6 12h-20zM${win.x + 158} ${win.y + 248}v-40l22 36z`,
      fill: "text",
    },
    { rect: [win.x + win.w / 2 - 5, win.y, 10, win.h], fill: "text" },
    { rect: [win.x, win.y + 92, win.w, 8], fill: "text" },
    {
      d: `M${win.x - 34} ${win.y - 26}H${win.x + 74}C${win.x + 62} ${win.y + 110} ${win.x + 26} ${win.y + 170} ${win.x - 4} ${win.y + 206}C${win.x + 10} ${win.y + 262} ${win.x + 14} ${win.y + 310} ${win.x + 16} ${win.y + 340}C${win.x} ${win.y + 350} ${win.x - 18} ${win.y + 334} ${win.x - 34} ${win.y + 346}Z`,
      fill: "surface",
    },
    ...[0, 1, 2].map(
      (i): Part => ({
        d: `M${win.x - 14 + i * 26} ${win.y - 20}C${win.x - 18 + i * 22} ${win.y + 80} ${win.x - 20 + i * 8} ${win.y + 150} ${win.x - 24 + i * 5} ${win.y + 200}`,
        stroke: "border",
        sw: 3,
      }),
    ),
    {
      d: `M${win.x - 38} ${win.y + 200}C${win.x - 22} ${win.y + 214} ${win.x - 10} ${win.y + 212} ${win.x + 4} ${win.y + 200}`,
      stroke: "pop",
      sw: 9,
    },
    { rect: [win.x - 54, win.y - 34, win.w + 108, 9, 4.5], fill: "text" },
    // The table.
    { rect: [0, table, n(wide), 200], fill: "surface" },
    ...checks,
    { rect: [0, table, n(wide), 8], fill: "text" },
    // Shadows fall to the right, away from the window.
    ...[
      [cx + 148, 494, 104],
      [cx - 66, 520, 128],
      [cup + 26, 536, 66],
    ].map(
      ([x = 0, y = 0, r = 1]): Part => ({ oval: [n(x), y, r, 13], fill: "text", opacity: 0.22 }),
    ),
    ...set(
      [
        ...branch(
          "M0 0C-6 -60 -40 -110 -92 -150",
          [
            [-20, -76, 176, 0.9],
            [-34, -98, 286, 0.95],
            [-60, -126, 184, 0.95],
            [-92, -150, 222, 1.05],
          ],
          "surface",
        ),
        ...branch(
          "M6 0C10 -80 8 -150 34 -218",
          [
            [8, -84, -34, 1],
            [10, -120, 208, 0.95],
            [16, -158, -26, 1.05],
            [22, -186, 216, 0.9],
            [34, -218, -62, 1.1],
          ],
          "pop",
        ),
        ...branch(
          "M12 0C30 -50 60 -84 108 -104",
          [
            [32, -48, 22, 0.9],
            [56, -76, -64, 0.95],
            [82, -94, 24, 0.9],
            [108, -104, -14, 1.05],
          ],
          "surface",
        ),
      ],
      n(cx + 104),
      330,
    ),
    // The jug.
    ...set(
      [
        { d: "M46 -120C104 -132 112 -40 54 -30", stroke: "text", sw: 14 },
        {
          d: "M-34 -164C-20 -156 22 -156 40 -166C38 -140 40 -128 54 -106C82 -58 66 0 40 0H-36C-64 0 -78 -58 -50 -106C-38 -126 -34 -138 -34 -164Z",
          fill: "text",
        },
        { d: "M-61 -76C-20 -62 28 -62 65 -76L69 -54C28 -40 -22 -40 -65 -54Z", fill: "pop" },
        { d: "M-65 -40C-22 -26 28 -26 68 -40", stroke: "surface", sw: 4 },
        { d: "M-42 -96C-52 -80 -56 -66 -56 -52", stroke: "surface", sw: 4, opacity: 0.5 },
      ],
      n(cx + 108),
      492,
    ),
    // The plate with lemons.
    ...set(
      [
        { oval: [0, 8, 132, 22], fill: "text" },
        { oval: [0, 2, 132, 22], fill: "bg" },
        { oval: [0, 2, 100, 14], fill: "border" },
        ...lemon(-10, -56, 4),
        ...lemon(-52, -20, -14),
        ...lemon(34, -22, 12),
        { d: "M-6 -84C-2 -94 6 -100 16 -102", stroke: "text", sw: 4 },
        ...at([{ d: leaf, fill: "accent" }], 14, -100, { rotate: 10, scale: 0.7 }),
      ],
      n(cx - 96),
      506,
    ),
    ...half(n(cx + 20), 552, 25),
    // The cup.
    ...set(
      [
        { d: "M34 -46C64 -52 64 -10 28 -12", stroke: "text", sw: 8 },
        { d: "M-40 -58H40C42 -24 28 0 14 0H-14C-28 0 -42 -24 -40 -58Z", fill: "bg" },
        { d: "M-39 -40C-14 -32 14 -32 39 -40L37 -26C14 -18 -14 -18 -37 -26Z", fill: "accent" },
        { oval: [0, -58, 40, 8], fill: "text" },
        {
          d: "M-10 -76C-20 -88 0 -94 -10 -108M10 -76C0 -88 20 -94 10 -108",
          stroke: "bg",
          sw: 4,
          opacity: 0.8,
        },
      ],
      n(cup),
      536,
    ),
  ];
  return {
    name: "Table by the window",
    width: w,
    height: h,
    parts: parts.map(scaled(k)),
  };
}

/** A street with old trees and three children on their way to school in the shade. */
export function avenue(w = 1260, h = 540): Art {
  const rand = dice(17);
  const k = h / 540;
  const wide = w / k;
  const line = 400;
  const homes: Part[] = [];
  const walls: Ink[] = ["pop", "surface", "border", "muted", "surface", "border"];
  let x = -20;
  for (let i = 0; x < wide; i++) {
    const hw = rand(74, 104);
    const wall = walls[i % walls.length] as Ink;
    const dark: Ink = wall === "muted" || wall === "pop" ? "bg" : "text";
    homes.push(
      ...at(house(hw, rand(120, 176), (i * 3 + 1) % 4, wall, dark, dark, rand), n(x), line),
    );
    x += hw + 1.5;
  }
  const tree = (cx: number, r: number, crown: Ink): Part[] =>
    at(
      [
        { d: `M-9 0C-6 -60 -6 -90 -7 ${n(-r * 1.3)}H7C6 -90 6 -60 9 0Z`, fill: "text" },
        {
          d: `M0 ${n(-r * 1.1)}L${n(r * 0.45)} ${n(-r * 1.7)}M0 ${n(-r * 1.35)}L${n(-r * 0.42)} ${n(-r * 1.9)}`,
          stroke: "text",
          sw: 6,
        },
        ...[
          [-0.55, -1.75, 0.62],
          [0.55, -1.7, 0.6],
          [0, -2.2, 0.72],
          [-0.2, -1.6, 0.55],
          [0.25, -1.62, 0.5],
        ].map(
          ([dx = 0, dy = 0, s = 1]): Part => ({
            oval: [n(dx * r), n(dy * r), n(s * r), n(s * r)],
            fill: crown,
          }),
        ),
        ...Array.from({ length: 13 }, (): Part => {
          const a = rand(0, Math.PI * 2);
          const d = r * rand(0.1, 0.72);
          const px = n(Math.cos(a) * d);
          const py = n(-1.85 * r + Math.sin(a) * d * 0.8);
          return {
            d: `M${n(px - 7)} ${py}Q${px} ${n(py + 8)} ${n(px + 7)} ${py}`,
            stroke: "bg",
            sw: 3,
            opacity: 0.55,
          };
        }),
      ],
      n(cx),
      line + 40,
    );
  const child = (cx: number, s: number, coat: Ink, bag: Ink, hair: string): Part[] =>
    at(
      [
        { d: "M-6 -26L-14 0M6 -26L13 -2", stroke: "text", sw: 7 },
        { d: "M-15 -60C-28 -60 -30 -32 -20 -28L-10 -30V-60Z", fill: bag },
        { d: "M-12 -64H8C16 -56 18 -36 17 -24H-15C-17 -40 -16 -56 -12 -64Z", fill: coat },
        { d: "M4 -54L22 -40", stroke: coat, sw: 7 },
        { oval: [0, -78, 14, 14], fill: "pop" },
        { d: hair, fill: "text" },
        { oval: [8, -77, 1.7, 1.7], fill: "bg" },
      ],
      n(cx),
      line + 88,
      { scale: s },
    );
  const step = Math.max(190, wide / Math.max(2, Math.round(wide / 235)));
  const trees = Array.from({ length: Math.ceil(wide / step) + 1 }, (_, i) => ({
    x: step * (i + 0.1),
    r: 74 + ((i * 7) % 5) * 6,
    crown: "accent" as Ink,
  }));
  const kids = wide * 0.56;
  const parts: Part[] = [
    { rect: [0, 0, n(wide), 540], fill: "bg" },
    { oval: [n(wide * 0.2), 84, 38, 38], fill: "pop" },
    ...homes,
    { rect: [0, line, n(wide), 140], fill: "surface" },
    { rect: [0, line, n(wide), 4], fill: "text" },
    ...Array.from(
      { length: Math.ceil(wide / 70) + 2 },
      (_, i): Part => ({
        d: `M${i * 70} ${line + 4}L${i * 70 - 60} 540`,
        stroke: "border",
        sw: 2,
      }),
    ),
    // The shade lies like one long carpet under the crowns.
    ...trees.map(
      (t): Part => ({
        oval: [n(t.x + 26), line + 62, n(Math.min(t.r * 1.7, step * 0.46)), 30],
        fill: "accent",
        opacity: 0.3,
      }),
    ),
    ...trees.flatMap((t) => tree(t.x, t.r, t.crown)),
    ...child(
      kids,
      0.92,
      "accent",
      "text",
      "M-14 -80C-14 -98 14 -98 14 -82C6 -88 -2 -86 -6 -80L-8 -66C-16 -68 -15 -76 -14 -80Z",
    ),
    ...child(
      kids + 62,
      0.78,
      "text",
      "accent",
      "M-14 -78C-16 -98 12 -98 14 -84C4 -84 -4 -86 -8 -76ZM-14 -84C-26 -88 -28 -74 -22 -68C-22 -76 -18 -80 -13 -78Z",
    ),
    ...child(
      kids + 128,
      1.02,
      "accent",
      "text",
      "M-15 -80C-18 -98 16 -100 15 -84H20C20 -82 4 -84 -15 -80Z",
    ),
  ];
  return { name: "Street with old trees", width: w, height: h, parts: parts.map(scaled(k)) };
}
