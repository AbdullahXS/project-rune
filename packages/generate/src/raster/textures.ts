/** Textures computed pixel by pixel. All but the light ones repeat without a seam. */
import { fbm, hash, noise, random } from "../random.ts";
import { choice, num, type RasterGenerator, type Settings } from "../types.ts";

type Rgb = [number, number, number];
type Shade = (u: number, v: number) => Rgb;

const mix = (a: Rgb, b: Rgb, t: number): Rgb => {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};
/** A colour along the whole list, t from 0 to 1. */
const ramp = (colors: Rgb[], t: number): Rgb => {
  const at = Math.min(0.999999, Math.max(0, t)) * (colors.length - 1);
  const i = Math.floor(at);
  return mix(colors[i]!, colors[i + 1] ?? colors[i]!, at - i);
};
const lift = (c: Rgb, v: number): Rgb => [c[0] + v, c[1] + v, c[2] + v];

interface Input {
  settings: Settings;
  seed: number;
  colors: Rgb[];
  width: number;
  height: number;
}

function texture(
  id: string,
  label: string,
  settings: RasterGenerator["settings"],
  colors: string[],
  shader: (input: Input, s: Record<string, number>) => Shade,
  tileable = true,
): RasterGenerator {
  return {
    id,
    version: 1,
    label,
    category: "Textures",
    kind: "raster",
    tileable,
    settings: [...settings, num("grain", "Grain", 0, 100, 0)],
    colors,
    *paint({ settings, seed, colors, width, height, data }) {
      const shade = shader({ settings, seed, colors, width, height }, settings as never);
      const grain = ((settings.grain as number) / 100) * 60;
      let at = 0;
      for (let y = 0; y < height; y++) {
        const v = y / height;
        for (let x = 0; x < width; x++) {
          const [r, g, b] = shade(x / width, v);
          const g0 = grain ? (hash(x, y, seed + 77) - 0.5) * grain : 0;
          data[at] = r + g0;
          data[at + 1] = g + g0;
          data[at + 2] = b + g0;
          data[at + 3] = 255;
          at += 4;
        }
        if (y % 32 === 31) yield (y + 1) / height;
      }
    },
  };
}

/** Distance between two points of a tile, going round the edges. */
const around = (a: number, b: number) => {
  const d = Math.abs(a - b) % 1;
  return d > 0.5 ? 1 - d : d;
};

const mesh = texture(
  "mesh",
  "Mesh gradient",
  [
    num("points", "Points", 3, 10, 5),
    num("soft", "Softness", 10, 100, 60),
    num("warp", "Warp", 0, 100, 35),
  ],
  ["#FF6B6B", "#4D96FF", "#FFD93D", "#6BCB77", "#9D4EDD"],
  ({ seed, colors }, s) => {
    const r = random(seed);
    const points = Array.from({ length: s.points! }, (_, i) => ({
      x: r(),
      y: r(),
      c: colors[i % colors.length]!,
    }));
    const power = 4.2 - (s.soft! / 100) * 2.7;
    const warp = s.warp! / 300;
    return (u, v) => {
      const x = u + (fbm(u, v, 3, 3, 2, seed) - 0.5) * warp;
      const y = v + (fbm(u, v, 3, 3, 2, seed + 5) - 0.5) * warp;
      let total = 0;
      const out: Rgb = [0, 0, 0];
      for (const p of points) {
        const dx = around(x, p.x);
        const dy = around(y, p.y);
        const w = 1 / ((dx * dx + dy * dy) ** (power / 2) + 1e-5);
        total += w;
        out[0] += p.c[0] * w;
        out[1] += p.c[1] * w;
        out[2] += p.c[2] * w;
      }
      return [out[0] / total, out[1] / total, out[2] / total];
    };
  },
);

const noisy = texture(
  "noise",
  "Noise",
  [
    num("scale", "Scale", 1, 128, 8),
    num("octaves", "Detail", 1, 7, 4),
    num("contrast", "Contrast", 0, 100, 40),
    choice("style", "Style", [
      ["smooth", "Smooth"],
      ["static", "Static"],
      ["ridged", "Ridged"],
    ]),
  ],
  ["#101014", "#8B8FA3", "#F4F4F6"],
  ({ seed, colors, width, height, settings }, s) => {
    const k = 1 + s.contrast! / 30;
    if (settings.style === "static") {
      const size = Math.max(1, Math.round(width / (s.scale! * 8)));
      return (u, v) =>
        ramp(colors, hash(Math.floor((u * width) / size), Math.floor((v * height) / size), seed));
    }
    return (u, v) => {
      let t = fbm(u, v, s.scale!, s.scale!, s.octaves!, seed);
      if (settings.style === "ridged") t = 1 - Math.abs(t * 2 - 1);
      return ramp(colors, (t - 0.5) * k + 0.5);
    };
  },
);

const marble = texture(
  "marble",
  "Marble",
  [
    num("veins", "Veins", 1, 9, 3),
    num("twist", "Twist", 0, 100, 55),
    num("sharp", "Sharpness", 1, 100, 45),
  ],
  ["#EEEAE4", "#B9B2A8", "#4A4744"],
  ({ seed, colors }, s) =>
    (u, v) => {
      const t = (fbm(u, v, 3, 3, 5, seed) - 0.5) * (s.twist! / 12);
      const vein =
        Math.abs(Math.sin(((u + v) * s.veins! + t) * Math.PI)) ** (0.1 + (101 - s.sharp!) / 140);
      const base = mix(colors[0]!, colors[1]!, fbm(u, v, 5, 5, 4, seed + 9) * 1.6 - 0.45);
      return mix(colors[2] ?? colors[1]!, base, vein);
    },
);

const paper = texture(
  "paper",
  "Paper",
  [
    num("fibre", "Fibres", 0, 100, 45),
    num("tooth", "Tooth", 0, 100, 50),
    num("mottle", "Mottling", 0, 100, 25),
  ],
  ["#F3EEE3", "#C9BFA8"],
  ({ seed, colors }, s) =>
    (u, v) => {
      const fibre = Math.max(
        noise(u * 320, v * 40, 320, 40, seed) * noise(u * 40, v * 320, 40, 320, seed + 1) - 0.45,
        0,
      );
      const tooth = fbm(u, v, 220, 220, 2, seed + 2) - 0.5;
      const mottle = fbm(u, v, 4, 4, 4, seed + 3) - 0.5;
      const c = mix(
        colors[0]!,
        colors[1] ?? colors[0]!,
        (fibre * s.fibre!) / 40 + (mottle * s.mottle!) / 60,
      );
      return lift(c, tooth * (s.tooth! / 3));
    },
);

const fabric = texture(
  "fabric",
  "Fabric",
  [
    num("threads", "Threads", 20, 240, 90),
    num("depth", "Depth", 0, 100, 60),
    choice("weave", "Weave", [
      ["plain", "Plain"],
      ["twill", "Twill"],
      ["basket", "Basket"],
    ]),
  ],
  ["#2F4858", "#86A3B8"],
  ({ seed, colors, settings }, s) => {
    const count = Math.round(s.threads! / 4) * 4;
    return (u, v) => {
      const x = u * count;
      const y = v * count;
      const i = Math.floor(x);
      const j = Math.floor(y);
      const warpUp =
        settings.weave === "twill"
          ? ((i + j) & 3) < 2
          : settings.weave === "basket"
            ? (((i >> 1) + (j >> 1)) & 1) === 0
            : ((i + j) & 1) === 0;
      const across = warpUp ? x - i : y - j;
      const round = Math.sin(across * Math.PI);
      const slub =
        noise(
          warpUp ? i : u * 12,
          warpUp ? v * 12 : j,
          warpUp ? count : 12,
          warpUp ? 12 : count,
          seed,
        ) - 0.5;
      const base = warpUp ? colors[0]! : (colors[1] ?? colors[0]!);
      return lift(base, (round - 0.65) * (s.depth! * 0.9) + slub * 36);
    };
  },
);

const wood = texture(
  "wood",
  "Wood",
  [
    num("rings", "Rings", 3, 40, 14),
    num("wander", "Wander", 0, 100, 40),
    num("planks", "Planks", 1, 10, 1),
  ],
  ["#C89B6D", "#8A5A36", "#5A3620"],
  ({ seed, colors }, s) =>
    (u, v) => {
      const plank = Math.floor(u * s.planks!);
      const shift = hash(plank, 0, seed);
      const bend = (fbm(u, (v + shift) % 1, 4, 2, 4, seed + plank) - 0.5) * (s.wander! / 18);
      const local = u * s.planks! - plank;
      const ring = (local * (s.rings! / s.planks!) * 2 + bend * 3 + shift * 7) % 1;
      const pore = noise(u * 260, v * 22, 260, 22, seed + 4) - 0.5;
      let c = ramp(colors, Math.abs(ring) ** 2.2 + pore * 0.35);
      if (s.planks! > 1) c = lift(c, (hash(plank, 1, seed) - 0.5) * 36);
      return s.planks! > 1 && (local < 0.012 || local > 0.988) ? lift(c, -55) : c;
    },
);

const concrete = texture(
  "concrete",
  "Concrete",
  [
    num("patches", "Patches", 0, 100, 50),
    num("pits", "Pits", 0, 100, 40),
    num("rough", "Roughness", 0, 100, 45),
  ],
  ["#A9A8A4", "#74726E"],
  ({ seed, colors }, s) =>
    (u, v) => {
      const patch = (fbm(u, v, 5, 5, 6, seed) - 0.5) * (s.patches! / 25) + 0.35;
      const rough = (fbm(u, v, 90, 90, 3, seed + 1) - 0.5) * s.rough!;
      const pit = noise(u * 140, v * 140, 140, 140, seed + 2);
      const c = lift(mix(colors[0]!, colors[1] ?? colors[0]!, patch), rough);
      return pit > 1 - s.pits! / 500 ? lift(c, -60 * (pit - (1 - s.pits! / 500)) * 12) : c;
    },
);

const clouds = texture(
  "clouds",
  "Clouds",
  [
    num("scale", "Scale", 1, 12, 4),
    num("cover", "Cover", 0, 100, 45),
    num("soft", "Softness", 1, 100, 55),
  ],
  ["#4A90D9", "#FFFFFF"],
  ({ seed, colors }, s) =>
    (u, v) => {
      const q = fbm(u, v, s.scale!, s.scale!, 4, seed + 3) - 0.5;
      const t = fbm((u + q * 0.15 + 1) % 1, (v + q * 0.15 + 1) % 1, s.scale!, s.scale!, 6, seed);
      const edge = 0.75 - s.cover! / 200;
      return mix(colors[0]!, colors[1] ?? colors[0]!, (t - edge) / (0.02 + s.soft! / 250) + 0.5);
    },
);

/** Soft discs, wrapped at the edges. Looked up through a coarse grid so large pictures stay quick. */
const bokeh = texture(
  "bokeh",
  "Bokeh",
  [
    num("lights", "Lights", 5, 120, 40),
    num("size", "Size", 2, 25, 9),
    num("soft", "Softness", 1, 100, 25),
  ],
  ["#0D1020", "#FFB347", "#FF5E8A", "#6EC6FF"],
  ({ seed, colors, width, height }, s) => {
    const r = random(seed);
    const aspect = height / width;
    const GRID = 12;
    type Disc = { x: number; y: number; radius: number; c: Rgb; a: number };
    const cells: Disc[][] = Array.from({ length: GRID * GRID }, () => []);
    for (let i = 0; i < s.lights!; i++) {
      const disc: Disc = {
        x: r(),
        y: r(),
        radius: (s.size! / 100) * r.range(0.35, 1),
        c: colors[1 + (i % Math.max(1, colors.length - 1))] ?? colors[0]!,
        a: r.range(0.18, 0.7),
      };
      const rx = Math.ceil(disc.radius * GRID) + 1;
      const ry = Math.ceil((disc.radius / aspect) * GRID) + 1;
      const seen = new Set<number>();
      for (let dy = -ry; dy <= ry; dy++) {
        for (let dx = -rx; dx <= rx; dx++) {
          const cx = (((Math.floor(disc.x * GRID) + dx) % GRID) + GRID) % GRID;
          const cy = (((Math.floor(disc.y * GRID) + dy) % GRID) + GRID) % GRID;
          seen.add(cy * GRID + cx);
        }
      }
      for (const k of seen) cells[k]!.push(disc);
    }
    const soft = s.soft! / 100;
    return (u, v) => {
      let c = colors[0]!;
      for (const d of cells[Math.floor(v * GRID) * GRID + Math.floor(u * GRID)]!) {
        const dx = around(u, d.x);
        const dy = around(v, d.y) * aspect;
        const dist = Math.sqrt(dx * dx + dy * dy) / d.radius;
        if (dist >= 1) continue;
        const alpha = d.a * Math.min(1, (1 - dist) / (0.03 + soft)) * (0.75 + 0.25 * dist * dist);
        // Screen: light adds up and never exceeds white.
        c = [
          c[0] + ((255 - c[0]) * d.c[0] * alpha) / 255,
          c[1] + ((255 - c[1]) * d.c[1] * alpha) / 255,
          c[2] + ((255 - c[2]) * d.c[2] * alpha) / 255,
        ];
      }
      return c;
    };
  },
);

const leak = texture(
  "light-leak",
  "Light leak",
  [num("leaks", "Leaks", 1, 7, 3), num("reach", "Reach", 10, 100, 55)],
  ["#0B0705", "#FF5A1F", "#FFC24B", "#D7265D"],
  ({ seed, colors }, s) => {
    const r = random(seed);
    const leaks = Array.from({ length: s.leaks! }, (_, i) => {
      const side = r.int(0, 3);
      const t = r();
      return {
        x: side === 0 ? 0 : side === 1 ? 1 : t,
        y: side === 2 ? 0 : side === 3 ? 1 : t,
        long: r.range(0.5, 1.4),
        c: colors[1 + (i % Math.max(1, colors.length - 1))] ?? colors[0]!,
      };
    });
    const reach = s.reach! / 100;
    return (u, v) => {
      const bend = (fbm(u, v, 3, 3, 3, seed) - 0.5) * 0.5;
      let c = colors[0]!;
      for (const l of leaks) {
        const d = Math.hypot((u - l.x + bend) / l.long, (v - l.y - bend) * l.long);
        const a = Math.max(0, 1 - d / reach) ** 1.6;
        c = [
          c[0] + ((255 - c[0]) * l.c[0] * a) / 255,
          c[1] + ((255 - c[1]) * l.c[1] * a) / 255,
          c[2] + ((255 - c[2]) * l.c[2] * a) / 255,
        ];
      }
      return c;
    };
  },
  false,
);

const foil = texture(
  "foil",
  "Foil",
  [
    num("crinkle", "Crinkle", 2, 24, 7),
    num("shine", "Shine", 0, 100, 60),
    num("sweep", "Colour sweep", 0, 6, 1),
  ],
  ["#8C6D2C", "#F6E3A1", "#B88A2E", "#FFF7CF"],
  ({ seed, colors }, s) => {
    const n0 = s.crinkle!;
    const height = (u: number, v: number) => Math.abs(fbm(u, v, n0, n0, 4, seed) * 2 - 1);
    return (u, v) => {
      const h = height(u, v);
      const slope = height((u + 0.004) % 1, v) - h + (height(u, (v + 0.004) % 1) - h);
      // An even number of half sweeps, so the colours meet at the edges.
      const t = (h * 1.3 + (u + v) * s.sweep! * 2) % 2;
      const base = ramp(colors, t > 1 ? 2 - t : t);
      return lift(base, slope * s.shine! * 9);
    };
  },
);

export const TEXTURES = [
  mesh,
  noisy,
  marble,
  paper,
  fabric,
  wood,
  concrete,
  clouds,
  bokeh,
  leak,
  foil,
];
