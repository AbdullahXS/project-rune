import type { Recipe } from "../types.ts";

/** Trim, dashes, the living outline and repeated copies, set in motion. */

export const SHAPE_PRESETS: Recipe[] = [
  {
    id: "shape-draw",
    name: "Draw on",
    kind: "shape",
    needs: "shape",
    duration: 1.2,
    shape: {
      stroke: true,
      fill: "in",
      trim: {
        end: {
          own: true,
          keys: [
            [0, 0, "strong"],
            [1, 1],
          ],
        },
      },
    },
  },
  {
    id: "shape-chase",
    name: "Chase",
    kind: "shape",
    needs: "shape",
    duration: 1.8,
    cycle: true,
    shape: {
      stroke: true,
      fill: "none",
      trim: {
        start: 0,
        end: 0.3,
        offset: {
          turn: true,
          keys: [
            [0, 0, "linear"],
            [1, 1],
          ],
        },
      },
    },
  },
  {
    id: "shape-march",
    name: "Marching dashes",
    kind: "shape",
    needs: "shape",
    duration: 1,
    cycle: true,
    shape: {
      stroke: true,
      dash: {
        length: { px: 28 },
        gap: { px: 20 },
        offset: {
          px: true,
          turn: true,
          keys: [
            [0, 0, "linear"],
            [1, 48],
          ],
        },
      },
    },
  },
  {
    id: "shape-alive",
    name: "Living outline",
    kind: "shape",
    needs: "shape",
    duration: 2,
    cycle: true,
    shape: {
      wiggle: {
        size: { short: 0.06 },
        detail: 7,
        evolution: {
          turn: true,
          keys: [
            [0, 0, "linear"],
            [1, 1],
          ],
        },
      },
    },
  },
  {
    id: "shape-echo",
    name: "Echo",
    kind: "shape",
    needs: "shape",
    duration: 1,
    shape: {
      repeat: {
        copies: {
          keys: [
            [0, 1, "expoOut"],
            [1, 6],
          ],
        },
        position: { box: [0.16, -0.16] },
        fade: 0.08,
      },
    },
  },
  {
    id: "shape-rings",
    name: "Ripple rings",
    kind: "shape",
    needs: "shape",
    duration: 1.4,
    shape: {
      stroke: true,
      fill: "none",
      repeat: {
        copies: {
          keys: [
            [0, 1, "out"],
            [1, 5],
          ],
        },
        scale: [1.22, 1.22],
        fade: 0.05,
      },
    },
  },
  {
    id: "shape-fan",
    name: "Fan out",
    kind: "shape",
    needs: "shape",
    duration: 1.4,
    shape: {
      repeat: {
        copies: 6,
        rotation: {
          keys: [
            [0, 0, "expoOut"],
            [1, 15],
          ],
        },
        fade: 0.2,
      },
    },
  },
];
