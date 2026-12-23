import {
  type Composition,
  createEffect,
  type Effect,
  type IdFactory,
  type ParticlesProps,
} from "@rune/document";

/**
 * Ready-made particles. Each is only a set of ordinary settings, so all of it can be changed in the
 * inspector afterwards. Lengths are written for a frame 1080 px on its short side.
 */

type Frame = Pick<Composition, "width" | "height">;
export interface ParticleLook {
  id: string;
  name: string;
  /** Fast things are drawn out along their way. */
  motionBlur?: boolean;
  glow?: { radius: number; threshold: number; intensity?: number };
  props(frame: Frame, px: (v: number) => number): Partial<ParticlesProps>;
}

const FADE = [
  { t: 0, v: 0 },
  { t: 0.06, v: 1 },
  { t: 0.9, v: 1 },
  { t: 1, v: 0 },
];

export const PARTICLE_LOOKS: readonly ParticleLook[] = [
  {
    id: "snow",
    name: "Snow",
    props: ({ width, height }, px) => {
      // Long enough for the slowest flake to cross the frame.
      const cross = height / px(120);
      return {
        emitter: {
          shape: { kind: "box", size: { v: [width * 1.25, px(20)] } },
          position: { v: [0, -height / 2 - px(40)] },
        },
        rate: { v: Math.round((90 * width) / height) },
        prewarm: Math.ceil(cross * 1.5),
        life: [cross * 1.2, cross * 1.6],
        speed: [px(80), px(150)],
        direction: { v: 90 },
        spread: { v: 20 },
        turbulence: { amount: { v: px(56) }, scale: px(320), speed: 0.15 },
        depth: 0.9,
        size: [px(5), px(15)],
        look: { kind: "circle", softness: 0.65 },
        opacityOverLife: FADE,
        colorOverLife: [{ t: 0, v: "#ffffff" }],
      };
    },
  },
  {
    id: "rain",
    name: "Rain",
    props: ({ width, height }, px) => ({
      emitter: {
        shape: { kind: "box", size: { v: [width * 1.3, px(20)] } },
        position: { v: [px(90), -height / 2 - px(120)] },
      },
      rate: { v: Math.round((420 * width) / height) },
      prewarm: 3,
      life: [height / px(850), height / px(700)],
      speed: [px(1500), px(1900)],
      direction: { v: 97 },
      spread: { v: 1.5 },
      depth: 0.8,
      size: [px(1.6), px(3)],
      look: { kind: "streak", length: 0.035 },
      opacityOverLife: [{ t: 0, v: 0.5 }],
      colorOverLife: [{ t: 0, v: "#cfe0f2" }],
    }),
  },
  {
    id: "dust",
    name: "Floating dust",
    glow: { radius: 30, threshold: 0.4 },
    props: ({ width, height }, px) => ({
      emitter: {
        shape: { kind: "ellipse", size: { v: [width * 0.95, height * 0.8] } },
        position: { v: [0, 0] },
      },
      rate: { v: 110 },
      prewarm: 8,
      life: [4, 8],
      speed: [px(6), px(44)],
      spread: { v: 360 },
      gravity: [0, -px(8)],
      turbulence: { amount: { v: px(90) }, scale: px(280), speed: 0.2 },
      depth: 1,
      size: [px(3), px(11)],
      look: { kind: "circle", softness: 0.6 },
      opacityOverLife: [
        { t: 0, v: 0 },
        { t: 0.3, v: 1 },
        { t: 0.7, v: 0.8 },
        { t: 1, v: 0 },
      ],
      colorOverLife: [
        { t: 0, v: "#ffe6a3" },
        { t: 1, v: "#c9861d" },
      ],
      overlap: "add",
    }),
  },
  {
    id: "sparks",
    name: "Sparks",
    motionBlur: true,
    glow: { radius: 48, threshold: 0.3 },
    props: ({ height }, px) => ({
      emitter: { shape: { kind: "point" }, position: { v: [0, height * 0.3] } },
      bursts: [{ t: 0, count: 260 }],
      rate: { v: 320 },
      life: [0.4, 1.5],
      speed: [px(300), px(1440)],
      direction: { v: -90 },
      spread: { v: 110 },
      gravity: [0, px(1800)],
      drag: 1.2,
      turbulence: { amount: { v: px(16) }, scale: px(180), speed: 1 },
      size: [px(3), px(8)],
      look: { kind: "streak", length: 0.06 },
      opacityOverLife: [
        { t: 0.6, v: 1 },
        { t: 1, v: 0 },
      ],
      colorOverLife: [
        { t: 0, v: "#fff3c4" },
        { t: 0.3, v: "#ffa126" },
        { t: 1, v: "#b3240a" },
      ],
      overlap: "add",
    }),
  },
  {
    id: "embers",
    name: "Embers",
    glow: { radius: 36, threshold: 0.3 },
    props: ({ width, height }, px) => ({
      emitter: {
        shape: { kind: "box", size: { v: [width * 1.1, px(40)] } },
        position: { v: [0, height / 2 + px(30)] },
      },
      rate: { v: 70 },
      prewarm: 7,
      life: [3, 7],
      speed: [px(90), px(300)],
      direction: { v: -86 },
      spread: { v: 36 },
      gravity: [px(12), -px(24)],
      turbulence: { amount: { v: px(110) }, scale: px(240), speed: 0.45 },
      depth: 1,
      size: [px(3), px(9)],
      sizeOverLife: [
        { t: 0.5, v: 1 },
        { t: 1, v: 0.2 },
      ],
      look: { kind: "circle", softness: 0.35 },
      opacityOverLife: [
        { t: 0, v: 0 },
        { t: 0.08, v: 1 },
        { t: 0.6, v: 0.9 },
        { t: 1, v: 0 },
      ],
      colorOverLife: [
        { t: 0, v: "#ffdf9a" },
        { t: 0.35, v: "#ff7a1a" },
        { t: 1, v: "#8c1503" },
      ],
      overlap: "add",
    }),
  },
  {
    id: "confetti",
    name: "Confetti",
    motionBlur: true,
    props: ({ height }, px) => ({
      emitter: { shape: { kind: "point" }, position: { v: [0, height * 0.46] } },
      bursts: [{ t: 0, count: 360 }],
      rate: { v: 0 },
      life: [4, 5.5],
      speed: [px(600), px(2300)],
      direction: { v: -90 },
      spread: { v: 100 },
      gravity: [0, px(840)],
      drag: 1.4,
      turbulence: { amount: { v: px(60) }, scale: px(240), speed: 0.6 },
      depth: 0.5,
      size: [px(18), px(30)],
      rotation: [0, 360],
      spin: [-320, 320],
      look: { kind: "square" },
      opacityOverLife: [
        { t: 0.85, v: 1 },
        { t: 1, v: 0 },
      ],
      colorOverLife: ["#ff4d6d", "#ffd166", "#06d6a0", "#4cc9f0", "#b388ff"].map((v, i) => ({
        t: i / 4,
        v,
      })),
      oneColor: true,
    }),
  },
  {
    id: "drops",
    name: "Liquid drops",
    props: (_, px) => ({
      emitter: { shape: { kind: "point" }, position: { v: [0, 0] } },
      bursts: [{ t: 0, count: 14 }],
      rate: { v: 22 },
      life: [2.5, 3.5],
      speed: [px(60), px(340)],
      spread: { v: 360 },
      drag: 0.7,
      gravity: [0, px(90)],
      turbulence: { amount: { v: px(60) }, scale: px(240), speed: 0.3 },
      size: [px(48), px(168)],
      sizeOverLife: [
        { t: 0, v: 0.2 },
        { t: 0.15, v: 1 },
        { t: 0.6, v: 1 },
        { t: 1, v: 0 },
      ],
      opacityOverLife: [{ t: 0, v: 1 }],
      look: { kind: "liquid", merge: 0.75 },
      colorOverLife: [
        { t: 0, v: "#ff7a59" },
        { t: 0.5, v: "#e23d80" },
        { t: 1, v: "#6c4bff" },
      ],
    }),
  },
];

export const pixelsFor = (frame: Frame) => {
  const k = Math.min(frame.width, frame.height) / 1080;
  return (v: number) => Math.round(v * k * 100) / 100;
};

/** What `addLayer` needs for one of them. */
export function particleLayer(look: ParticleLook, frame: Frame, ids?: IdFactory) {
  const px = pixelsFor(frame);
  const effects: Effect[] = look.glow
    ? [
        createEffect(
          "glow",
          {
            radius: { v: px(look.glow.radius) },
            threshold: { v: look.glow.threshold },
            intensity: { v: look.glow.intensity ?? 1 },
          },
          ids,
        ),
      ]
    : [];
  return {
    type: "particles" as const,
    name: look.name,
    props: look.props(frame, px),
    ...(effects.length && { effects }),
    ...(look.motionBlur && { motionBlur: true }),
  };
}
