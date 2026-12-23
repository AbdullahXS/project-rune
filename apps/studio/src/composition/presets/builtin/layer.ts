import type { Recipe } from "../types.ts";

/** Entrances and exits of any layer. Values are changes to what the layer already has. */

export const LAYER_IN: Recipe[] = [
  {
    id: "in-slide-up",
    name: "Slide up",
    kind: "layer-in",
    duration: 0.8,
    tracks: [
      {
        on: "position",
        unit: "px",
        keys: [
          [0, [0, 160], "expoOut"],
          [1, [0, 0]],
        ],
      },
      {
        on: "opacity",
        keys: [
          [0, 0, "out"],
          [0.5, 1],
          [1, 1],
        ],
      },
    ],
  },
  {
    id: "in-whip",
    name: "Whip",
    kind: "layer-in",
    duration: 0.7,
    tracks: [
      {
        on: "position",
        unit: "px",
        keys: [
          [0, [-900, 0], "expoOut"],
          [1, [0, 0]],
        ],
      },
      {
        on: "opacity",
        keys: [
          [0, 0, "linear"],
          [0.2, 1],
          [1, 1],
        ],
      },
    ],
    effects: [
      {
        type: "directionalBlur",
        params: {
          angle: 0,
          length: {
            keys: [
              [0, 260, "out"],
              [0.6, 0],
              [1, 0],
            ],
          },
        },
      },
    ],
  },
  {
    id: "in-pop",
    name: "Pop",
    kind: "layer-in",
    duration: 0.8,
    tracks: [
      {
        on: "scale",
        keys: [
          [0, 0, "out"],
          [0.5, 1.14, "easy"],
          [0.75, 0.96, "easy"],
          [1, 1],
        ],
      },
      {
        on: "opacity",
        keys: [
          [0, 0, "linear"],
          [0.15, 1],
          [1, 1],
        ],
      },
    ],
  },
  {
    id: "in-drop",
    name: "Drop",
    kind: "layer-in",
    duration: 1.1,
    tracks: [
      {
        on: "position",
        unit: "box",
        keys: [
          [0, [0, -1.15], "in"],
          [0.45, [0, 0], "out"],
          [0.65, [0, -0.22], "in"],
          [0.82, [0, 0], "out"],
          [0.91, [0, -0.05], "in"],
          [1, [0, 0]],
        ],
      },
      {
        on: "scale",
        keys: [
          [0, [0.92, 1.1], "linear"],
          [0.45, [0.94, 1.08], "linear"],
          [0.52, [1.14, 0.86], "easy"],
          [0.65, [0.98, 1.03], "easy"],
          [0.82, [1.04, 0.96], "easy"],
          [1, 1],
        ],
      },
      {
        on: "opacity",
        keys: [
          [0, 0, "linear"],
          [0.12, 1],
          [1, 1],
        ],
      },
    ],
  },
  {
    id: "in-spin",
    name: "Spin in",
    kind: "layer-in",
    duration: 1,
    tracks: [
      {
        on: "rotation",
        keys: [
          [0, -200, "expoOut"],
          [1, 0],
        ],
      },
      {
        on: "scale",
        keys: [
          [0, 0.2, "expoOut"],
          [1, 1],
        ],
      },
      {
        on: "opacity",
        keys: [
          [0, 0, "out"],
          [0.4, 1],
          [1, 1],
        ],
      },
    ],
  },
  {
    id: "in-focus",
    name: "Focus pull",
    kind: "layer-in",
    duration: 1.2,
    tracks: [
      {
        on: "scale",
        keys: [
          [0, 1.18, "expoOut"],
          [1, 1],
        ],
      },
      {
        on: "opacity",
        keys: [
          [0, 0, "easy"],
          [0.7, 1],
          [1, 1],
        ],
      },
    ],
    effects: [
      {
        type: "blur",
        params: {
          radius: {
            keys: [
              [0, 48, "out"],
              [1, 0],
            ],
          },
        },
      },
    ],
  },
  {
    id: "in-wipe",
    name: "Wipe in",
    kind: "layer-in",
    duration: 0.9,
    effects: [
      {
        type: "linearWipe",
        params: {
          angle: 180,
          softness: 60,
          progress: {
            keys: [
              [0, 1, "strong"],
              [1, 0],
            ],
          },
        },
      },
    ],
  },
  {
    id: "in-clock",
    name: "Clock wipe",
    kind: "layer-in",
    duration: 1,
    effects: [
      {
        type: "radialWipe",
        params: {
          angle: -90,
          softness: 6,
          progress: {
            keys: [
              [0, 1, "easy"],
              [1, 0],
            ],
          },
        },
      },
    ],
  },
  {
    id: "in-dissolve",
    name: "Ember in",
    kind: "layer-in",
    duration: 1.3,
    effects: [
      {
        type: "dissolve",
        params: {
          size: 140,
          edge: 1.6,
          progress: {
            keys: [
              [0, 1, "easy"],
              [1, 0],
            ],
          },
        },
      },
    ],
  },
];

export const LAYER_OUT: Recipe[] = [
  {
    id: "out-slide",
    name: "Slide down",
    kind: "layer-out",
    duration: 0.6,
    tracks: [
      {
        on: "position",
        unit: "px",
        keys: [
          [0, [0, 0], "expoIn"],
          [1, [0, 160]],
        ],
      },
      {
        on: "opacity",
        keys: [
          [0, 1],
          [0.5, 1, "in"],
          [1, 0],
        ],
      },
    ],
  },
  {
    id: "out-zoom",
    name: "Zoom through",
    kind: "layer-out",
    duration: 0.7,
    tracks: [
      {
        on: "scale",
        keys: [
          [0, 1, "expoIn"],
          [1, 2.2],
        ],
      },
      {
        on: "opacity",
        keys: [
          [0, 1, "in"],
          [1, 0],
        ],
      },
    ],
    effects: [
      {
        type: "zoomBlur",
        params: {
          amount: {
            keys: [
              [0, 0, "in"],
              [1, 0.3],
            ],
          },
        },
      },
    ],
  },
  {
    id: "out-spin",
    name: "Spin away",
    kind: "layer-out",
    duration: 0.8,
    tracks: [
      {
        on: "rotation",
        keys: [
          [0, 0, "anticipate"],
          [1, 200],
        ],
      },
      {
        on: "scale",
        keys: [
          [0, 1, "anticipate"],
          [1, 0],
        ],
      },
      {
        on: "opacity",
        keys: [
          [0, 1],
          [0.7, 1, "linear"],
          [1, 0],
        ],
      },
    ],
  },
  {
    id: "out-fall",
    name: "Fall",
    kind: "layer-out",
    duration: 0.9,
    tracks: [
      {
        on: "position",
        unit: "px",
        keys: [
          [0, [0, 0], "anticipate"],
          [1, [120, 700]],
        ],
      },
      {
        on: "rotation",
        keys: [
          [0, 0, "in"],
          [1, 28],
        ],
      },
      {
        on: "opacity",
        keys: [
          [0, 1],
          [0.6, 1, "in"],
          [1, 0],
        ],
      },
    ],
  },
  {
    id: "out-wipe",
    name: "Wipe out",
    kind: "layer-out",
    duration: 0.8,
    effects: [
      {
        type: "linearWipe",
        params: {
          angle: 0,
          softness: 60,
          progress: {
            keys: [
              [0, 0, "strong"],
              [1, 1],
            ],
          },
        },
      },
    ],
  },
  {
    id: "out-dissolve",
    name: "Burn away",
    kind: "layer-out",
    duration: 1.2,
    effects: [
      {
        type: "dissolve",
        params: {
          size: 140,
          edge: 1.6,
          progress: {
            keys: [
              [0, 0, "easy"],
              [1, 1],
            ],
          },
        },
      },
    ],
  },
];
