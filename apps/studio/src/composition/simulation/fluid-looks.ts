import {
  type Composition,
  createFluidSource,
  type FluidProps,
  type FluidSource,
  type IdFactory,
} from "@rune/document";
import { pixelsFor } from "./particle-looks.ts";

/** Ready-made smoke, fire, ink and fog; lengths are for a frame 1080 px on its short side. */

type Frame = Pick<Composition, "width" | "height">;
type Px = (v: number) => number;
type Flow = Omit<FluidProps, "sources" | "width" | "height" | "seed">;

export interface FluidLook {
  id: string;
  name: string;
  seed: number;
  /** How much larger than the frame the layer is, so that no edge of it shows. */
  room?: number;
  flow(px: Px): Flow;
  /** `start`: when the layer begins, for what is keyed. */
  sources(frame: Frame, px: Px, start: number): Partial<Omit<FluidSource, "id">>[];
}

const v = <T>(value: T) => ({ v: value });
const ramp = (...stops: [number, string][]) => stops.map(([t, color]) => ({ t, v: color }));

const flames = (px: Px): Flow => ({
  detail: 448,
  lift: v(px(1250)),
  wind: v([0, 0]),
  swirl: v(0.5),
  turbulence: v(px(340)),
  fade: v(0.9),
  cool: v(1.7),
  slow: v(0.8),
  prewarm: 1.5,
  look: {
    colors: ramp(
      [0, "#1a1412"],
      [0.18, "#4a0d02"],
      [0.38, "#c22a04"],
      [0.62, "#ff7a12"],
      [0.85, "#ffc247"],
      [1, "#fff1c4"],
    ),
    by: "heat",
    cover: v(0.5),
    glow: v(1.25),
  },
});

export const FLUID_LOOKS: readonly FluidLook[] = [
  {
    id: "smoke",
    name: "Smoke",
    seed: 11,
    flow: (px) => ({
      detail: 448,
      lift: v(px(430)),
      wind: v([px(32), 0]),
      swirl: v(0.7),
      turbulence: v(px(110)),
      fade: v(0.12),
      cool: v(0.3),
      slow: v(0.35),
      // Already there when the layer begins, or a new layer would look empty.
      prewarm: 3,
      look: {
        colors: ramp([0, "#7e8796"], [0.5, "#c3c9d2"], [1, "#eef0f4"]),
        by: "density",
        cover: v(2.4),
        light: { direction: v(-160), amount: v(0.85), color: v("#ffd9b0") },
        glow: v(0),
      },
    }),
    sources: ({ height }, px) => [
      {
        position: v([px(-40), height * 0.4]),
        size: v([px(170), px(100)]),
        amount: v(9),
        heat: v(5),
      },
    ],
  },
  {
    id: "fire",
    name: "Fire",
    seed: 5,
    flow: flames,
    sources: ({ height }, px) => {
      const y = height * 0.36;
      return [
        { position: v([0, y]), size: v([px(300), px(90)]), amount: v(2), heat: v(9) },
        {
          position: v([px(-90), y + px(20)]),
          size: v([px(120), px(60)]),
          amount: v(1.5),
          heat: v(7),
        },
        {
          position: v([px(100), y + px(25)]),
          size: v([px(110), px(60)]),
          amount: v(1.5),
          heat: v(7),
        },
      ];
    },
  },
  {
    id: "ink",
    name: "Ink in water",
    seed: 21,
    flow: (px) => ({
      detail: 512,
      lift: v(px(-380)),
      wind: v([0, 0]),
      swirl: v(0.45),
      turbulence: v(px(38)),
      fade: v(0.02),
      cool: v(0.08),
      slow: v(0.12),
      walls: true,
      look: {
        colors: ramp([0, "#3b6fb0"], [0.35, "#1c3a86"], [1, "#0a0f3d"]),
        by: "density",
        cover: v(5.5),
        glow: v(0),
      },
    }),
    sources: ({ height }, px, start) => {
      // Poured for three seconds; the push has to end too, or it goes on stirring.
      const until = <T>(value: T, none: T) => ({
        v: value,
        keys: [
          { t: start, v: value },
          { t: start + 3.2, v: value },
          { t: start + 3.4, v: none },
        ],
      });
      const pour = (x: number, y: number, size: number, push: number) => ({
        position: v<[number, number]>([px(x), -height / 2 + px(y)]),
        size: v<[number, number]>([px(size), px(size)]),
        amount: until(5, 0),
        heat: until(5, 0),
        push: until<[number, number]>([0, px(push)], [0, 0]),
      });
      return [pour(-240, 70, 80, 750), pour(270, 60, 55, 560)];
    },
  },
  {
    id: "fog",
    name: "Fog",
    seed: 31,
    room: 1.25,
    flow: (px) => ({
      detail: 448,
      prewarm: 7,
      lift: v(0),
      wind: v([px(90), px(-4)]),
      swirl: v(0.35),
      turbulence: v(px(30)),
      fade: v(0.32),
      cool: v(1),
      slow: v(0.5),
      look: {
        colors: ramp([0, "#8798ad"], [1, "#d5dde6"]),
        by: "density",
        cover: v(1.1),
        light: { direction: v(-60), amount: v(0.6), color: v("#fff2dc") },
        glow: v(0),
      },
    }),
    // Banks side by side along the ground, however wide the frame is.
    sources: ({ width, height }, px) => {
      const banks = Math.max(2, Math.min(8, Math.round(width / px(480))));
      return Array.from({ length: banks }, (_, i) => ({
        position: v<[number, number]>([
          ((i + 0.5) / banks - 0.5) * width * 1.2,
          height * (i % 2 ? 0.42 : 0.37),
        ]),
        size: v<[number, number]>([((width * 1.2) / banks) * 1.15, px(200)]),
        amount: v(1.2),
        heat: v(0),
      }));
    },
  },
];

/** What `addLayer` needs for one of them. */
export function fluidLayer(look: FluidLook, frame: Frame, start: number, ids?: IdFactory) {
  const px = pixelsFor(frame);
  const size = (side: number) => Math.min(16384, Math.max(16, Math.round(side * (look.room ?? 1))));
  const sources = look.sources(frame, px, start);
  return {
    type: "fluid" as const,
    name: look.name,
    props: {
      ...look.flow(px),
      seed: look.seed,
      width: size(frame.width),
      height: size(frame.height),
      sources: sources.map((s, i) =>
        createFluidSource({ name: sources.length > 1 ? `Source ${i + 1}` : "Source", ...s }, ids),
      ),
    },
  };
}

/** Fire that comes off another layer `high` pixels tall; words stay readable in it. */
export const burning = (px: Px, high: number): Flow => ({
  ...flames(px),
  detail: 512,
  // Flames as tall as the layer: a small one must not disappear in a blaze.
  lift: v(Math.round(Math.min(px(1100), Math.max(px(420), high * 2.4)))),
  wind: v([px(35), 0]),
  swirl: v(0.6),
  turbulence: v(px(200)),
  fade: v(1.3),
  cool: v(2),
  prewarm: 0,
  look: {
    colors: ramp(
      [0, "#140c0a"],
      [0.18, "#4a0b02"],
      [0.4, "#c42c03"],
      [0.65, "#ff7c10"],
      [0.88, "#ffc84a"],
      [1, "#fff3cc"],
    ),
    by: "heat",
    cover: v(2.6),
    glow: v(1.15),
  },
});
