import type { Recipe, Step } from "../types.ts";

/** Movement that goes on for as long as the layer does. `duration` is one cycle. */

// A hand that is not quite steady, the same every time.
const JITTER: [number, number][] = [
  [0, 0],
  [7, -4],
  [-5, 6],
  [3, 5],
  [-8, -2],
  [4, -7],
  [-3, 2],
  [6, 3],
  [0, 0],
];

export const LOOPS: Recipe[] = [
  {
    id: "loop-float",
    name: "Float",
    kind: "loop",
    duration: 3,
    tracks: [
      {
        on: "position",
        unit: "px",
        keys: [
          [0, [0, 0], "easy"],
          [0.5, [0, -26], "easy"],
          [1, [0, 0]],
        ],
      },
    ],
  },
  {
    id: "loop-breathe",
    name: "Breathe",
    kind: "loop",
    duration: 3.6,
    tracks: [
      {
        on: "scale",
        keys: [
          [0, 1, "easy"],
          [0.5, 1.06, "easy"],
          [1, 1],
        ],
      },
    ],
  },
  {
    id: "loop-beat",
    name: "Heartbeat",
    kind: "loop",
    duration: 1.2,
    tracks: [
      {
        on: "scale",
        keys: [
          [0, 1, "out"],
          [0.12, 1.14, "easy"],
          [0.26, 1, "out"],
          [0.38, 1.09, "easy"],
          [0.56, 1],
          [1, 1],
        ],
      },
    ],
  },
  {
    id: "loop-swing",
    name: "Swing",
    kind: "loop",
    duration: 2.4,
    tracks: [
      {
        on: "rotation",
        keys: [
          [0, 0, "out"],
          [0.25, 7, "easy"],
          [0.75, -7, "in"],
          [1, 0],
        ],
      },
    ],
  },
  {
    id: "loop-spin",
    name: "Spin",
    kind: "loop",
    duration: 4,
    tracks: [
      {
        on: "rotation",
        keys: [
          [0, 0, "linear"],
          [1, 360],
        ],
      },
    ],
  },
  {
    id: "loop-jitter",
    name: "Jitter",
    kind: "loop",
    duration: 0.8,
    tracks: [
      {
        on: "position",
        unit: "px",
        keys: JITTER.map((v, i): Step<[number, number]> => [i / (JITTER.length - 1), v, "hold"]),
      },
    ],
  },
  {
    id: "loop-wave",
    name: "Wave",
    kind: "loop",
    needs: "text",
    duration: 1.8,
    animators: [
      { unit: "letter", motion: "sweep", overlap: 6, ease: "linear", position: [0, -0.35] },
    ],
  },
  {
    id: "loop-shimmer",
    name: "Colour pass",
    kind: "loop",
    needs: "text",
    duration: 2.2,
    animators: [
      {
        unit: "letter",
        motion: "sweep",
        overlap: 7,
        ease: "linear",
        fill: "#ffd166",
        scale: [1.1, 1.1],
      },
    ],
  },
  {
    id: "loop-sheen",
    name: "Light pass",
    kind: "loop",
    duration: 2.6,
    effects: [
      {
        type: "lightSweep",
        params: {
          angle: 24,
          width: 240,
          intensity: 2.2,
          position: {
            keys: [
              [0, -0.15, "easy"],
              [0.75, 1.15, "hold"],
              [1, 1.15, "hold"],
            ],
          },
        },
      },
    ],
  },
];
