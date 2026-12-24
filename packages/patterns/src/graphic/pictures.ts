/** Photo layouts, illustrations and tiles that repeat without a seam. */
import type { NodeSpec, StyleProps } from "@rune/document";
import {
  type Art,
  arches,
  bowl,
  type Ink,
  mountains,
  type Part,
  plant,
  skyline,
  sunWaves,
} from "../art.ts";
import { token } from "../scene.ts";
import type { Design, Frame, Gfx } from "./kit.ts";

/** An empty place for a photo. */
const photo = (
  g: Gfx,
  name: string,
  f: Frame & { h: number },
  style: StyleProps = {},
): NodeSpec => ({
  type: "image",
  name,
  a11y: { label: name },
  props: { assetId: null },
  style: {
    base: { ...g.place(f), objectFit: "cover", backgroundColor: token("surface"), ...style },
  },
});

export const photoPrint: Design = {
  photo: (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    const strip = u * 14;
    return [
      photo(g, "Photo", { x: m, y: m, w: W - m * 2, h: H - m - strip }),
      g.strip(
        { x: m, y: H - strip, w: W - m * 2, h: strip },
        [
          g.text("Low tide, Skomer", {
            size: u * 3.4,
            font: "display",
            weight: 600,
            style: { flexGrow: 1 },
          }),
          g.text("35 mm · f/8 · 1/250", { size: u * 2.2, ink: "muted", nowrap: true }),
        ],
        { name: "Caption" },
      ),
      s.box("Edge", {
        ...g.place({ x: u, y: u, w: W - u * 2, h: H - u * 2 }),
        borderStyle: "solid",
        borderWidth: 1,
        borderColor: token("border"),
      }),
    ];
  },
};

export const photoPair: Design = {
  comparison: (g) => {
    const { W, H, u, s } = g;
    const wide = W >= H;
    const w = wide ? W / 2 : W;
    const h = wide ? H : H / 2;
    const gap = Math.max(2, u * 0.6);
    const label = (text: string, x: number, y: number) =>
      s.row("Label", 0, [g.tag(text, u * 2.4, "text", "bg")], g.place({ x, y, w: u * 26 }));
    return [
      photo(g, "Before", { x: 0, y: 0, w: w - (wide ? gap / 2 : 0), h: h - (wide ? 0 : gap / 2) }),
      photo(g, "After", {
        x: wide ? w + gap / 2 : 0,
        y: wide ? 0 : h + gap / 2,
        w: w - (wide ? gap / 2 : 0),
        h: h - (wide ? 0 : gap / 2),
      }),
      label("Before", u * 4, u * 4),
      label("After", (wide ? w : 0) + u * 4, (wide ? 0 : h) + u * 4),
    ];
  },
};

export const contactSheet: Design = {
  sheet: (g) => {
    const { W, H, u } = g;
    const m = u * 5;
    const gap = u * 1.6;
    const head = u * 10;
    const cols = W >= H ? 4 : 3;
    const rows = W >= H ? 3 : 4;
    const w = (W - m * 2 - gap * (cols - 1)) / cols;
    const h = (H - m * 2 - head - gap * (rows - 1)) / rows;
    return [
      g.strip(
        { x: m, y: m, w: W - m * 2, h: head * 0.7 },
        [
          g.title("Selects", { size: u * 5, style: { flexGrow: 1 } }),
          g.text("Roll 12", { size: u * 2.4, ink: "muted" }),
        ],
        { name: "Heading" },
      ),
      ...Array.from({ length: cols * rows }, (_, i) =>
        photo(g, `Photo ${i + 1}`, {
          x: m + (i % cols) * (w + gap),
          y: m + head + Math.floor(i / cols) * (h + gap),
          w,
          h,
        }),
      ),
    ];
  },
};

export const landscape: Design = {
  drawing: (g) => {
    const { W, H } = g;
    return [g.art(mountains(W, H), { x: 0, y: 0, w: W, h: H })];
  },
};

export const stillLife: Design = {
  drawing: (g) => {
    const { W, H, u } = g;
    const table = H * 0.72;
    const pot = H * 0.52;
    const dish = u * 52;
    return [
      g.block("surface", { x: 0, y: 0, w: W, h: H }),
      g.block("text", { x: W * 0.12 - u, y: H * 0.08 - u, w: u * 34, h: u * 34 }),
      g.art(sunWaves(600, 600), { x: W * 0.12, y: H * 0.08, w: u * 32, h: u * 32 }),
      g.block("pop", { x: 0, y: table, w: W, h: H - table }),
      g.art(plant(), { x: W * 0.94 - pot * 0.727, y: table + u * 8 - pot, w: pot * 0.727, h: pot }),
      g.art(bowl(), { x: W * 0.1, y: table + u * 14 - dish * 0.808, w: dish, h: dish * 0.808 }),
    ];
  },
};

export const nightCity: Design = {
  drawing: (g) => {
    const { W, H, u } = g;
    const h = H * 0.62;
    return [
      g.art(skyline(Math.round((W / h) * 420), 420, 11), { x: 0, y: H - h, w: W, h }),
      g.art(
        { name: "Moon", width: 100, height: 100, parts: [{ oval: [50, 50, 50, 50], fill: "pop" }] },
        { x: W * 0.7, y: H * 0.1, w: u * 18, h: u * 18 },
      ),
    ];
  },
};

// ── tiles ─────────────────────────────────────────────────────────────────────

const tile = (name: string, parts: Part[]): Art => ({ name, width: 600, height: 600, parts });
const whole = (art: Art) => (g: Gfx) => [g.art(art, { x: 0, y: 0, w: g.W, h: g.H })];

/** Rows of scales: each row covers half of the one above, and the last meets the first. */
function scales(): Art {
  const inks: Ink[] = ["accent", "pop", "text"];
  const parts: Part[] = [{ rect: [0, 0, 600, 600], fill: "bg" }];
  const r = 100;
  for (let row = -2; row < 15; row++) {
    for (let col = -1; col < 4; col++) {
      const x = col * 200 + (row % 2 ? 100 : 0);
      const ink = inks[(((row % 6) + 6) % 6) % 3] as Ink;
      const y = row * 50;
      parts.push(
        { oval: [x, y, r, r], fill: "bg" },
        { oval: [x, y, r - 8, r - 8], fill: ink },
        { oval: [x, y, r - 34, r - 34], fill: "bg" },
        { oval: [x, y, r - 60, r - 60], fill: ink },
      );
    }
  }
  return tile("Scales", parts);
}

/** Chips of stone; one that leaves on a side comes back on the other. */
function terrazzo(): Art {
  const inks: Ink[] = ["accent", "pop", "text", "muted"];
  const parts: Part[] = [{ rect: [0, 0, 600, 600], fill: "surface" }];
  let seed = 7;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x1_0000_0000;
  };
  for (let i = 0; i < 64; i++) {
    const cx = (i % 8) * 75 + next() * 60;
    const cy = Math.floor(i / 8) * 75 + next() * 60;
    const size = 12 + next() * 26;
    const corners = 5 + Math.floor(next() * 3);
    const turn = next() * 6.28;
    const points = Array.from({ length: corners }, (_, k) => {
      const a = turn + (k / corners) * 6.283;
      const reach = size * (0.65 + next() * 0.45);
      return [Math.cos(a) * reach, Math.sin(a) * reach] as const;
    });
    for (const dx of [-600, 0, 600]) {
      for (const dy of [-600, 0, 600]) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < -45 || x > 645 || y < -45 || y > 645) continue;
        parts.push({
          d: `M${points.map(([px, py]) => `${(x + px).toFixed(1)} ${(y + py).toFixed(1)}`).join("L")}Z`,
          fill: inks[i % 4] as Ink,
        });
      }
    }
  }
  return tile("Terrazzo", parts);
}

/** Quarter circles in a square grid, turned so that they join into ribbons. */
function ribbons(): Art {
  const parts: Part[] = [{ rect: [0, 0, 600, 600], fill: "accent" }];
  const cores: Part[] = [];
  const s = 150;
  const turns = [0, 1, 1, 0, 1, 0, 0, 1, 0, 0, 1, 1, 1, 1, 0, 0];
  turns.forEach((turn, i) => {
    const x = (i % 4) * s;
    const y = Math.floor(i / 4) * s;
    const h = s / 2;
    const d = turn
      ? `M${x + h} ${y}A${h} ${h} 0 0 1 ${x} ${y + h}M${x + s} ${y + h}A${h} ${h} 0 0 0 ${x + h} ${y + s}`
      : `M${x + h} ${y}A${h} ${h} 0 0 0 ${x + s} ${y + h}M${x} ${y + h}A${h} ${h} 0 0 1 ${x + h} ${y + s}`;
    parts.push({ d, stroke: "bg", sw: 46 });
    cores.push({ d, stroke: "pop", sw: 16 });
  });
  return tile("Ribbons", [...parts, ...cores]);
}

export const patternScales: Design = { tile: whole(scales()) };
export const patternTerrazzo: Design = { tile: whole(terrazzo()) };
export const patternRibbons: Design = { tile: whole(ribbons()) };
export const patternArches: Design = {
  tile: (g) =>
    [0, 1, 2, 3].map((i) =>
      g.art(arches(600, 600), {
        x: ((i % 2) * g.W) / 2,
        y: (Math.floor(i / 2) * g.H) / 2,
        w: g.W / 2,
        h: g.H / 2,
      }),
    ),
};
