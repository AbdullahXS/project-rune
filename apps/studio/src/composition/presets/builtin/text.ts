import type { Recipe } from "../types.ts";

export const TEXT_IN: Recipe[] = [
  {
    id: "text-rise",
    name: "Rise",
    kind: "text-in",
    duration: 1.2,
    animators: [
      { unit: "letter", motion: "reveal", overlap: 8, soft: true, position: [0, 0.75], opacity: 0 },
    ],
  },
  {
    id: "text-fade",
    name: "Letter fade",
    kind: "text-in",
    duration: 1.1,
    animators: [{ unit: "letter", motion: "reveal", overlap: 6, ease: "linear", opacity: 0 }],
  },
  {
    id: "text-type",
    name: "Typewriter",
    kind: "text-in",
    duration: 2.4,
    each: 0.07,
    animators: [{ unit: "letter", motion: "reveal", hard: true, opacity: 0 }],
  },
  {
    id: "text-pop",
    name: "Letter pop",
    kind: "text-in",
    duration: 1.1,
    animators: [
      { unit: "letter", motion: "reveal", overlap: 3, ease: "linear", scale: [0, 0] },
      { unit: "letter", motion: "trail", overlap: 3, ease: "linear", scale: [1.28, 1.28] },
    ],
  },
  {
    id: "text-focus",
    name: "Blur in",
    kind: "text-in",
    duration: 1.5,
    animators: [
      {
        unit: "letter",
        motion: "reveal",
        overlap: 9,
        shuffle: true,
        ease: "easy",
        blur: 0.45,
        opacity: 0,
        scale: [1.25, 1.25],
      },
    ],
  },
  {
    id: "text-tracking",
    name: "Tracking in",
    kind: "text-in",
    duration: 1.6,
    animators: [
      { unit: "line", motion: "settle", ease: "expoOut", tracking: 0.4, opacity: 0, blur: 0.12 },
    ],
  },
  {
    id: "text-words",
    name: "Word slide",
    kind: "text-in",
    duration: 1.2,
    animators: [
      { unit: "word", motion: "reveal", overlap: 2, soft: true, position: [1.1, 0], opacity: 0 },
    ],
  },
  {
    id: "text-lines",
    name: "Line by line",
    kind: "text-in",
    duration: 1.3,
    animators: [
      { unit: "line", motion: "reveal", overlap: 1, soft: true, position: [0, 0.9], opacity: 0 },
    ],
  },
  {
    id: "text-flip",
    name: "Stand up",
    kind: "text-in",
    duration: 1.2,
    animators: [
      {
        unit: "letter",
        motion: "reveal",
        overlap: 5,
        ease: "linear",
        scale: [1, 0],
        position: [0, 0.35],
        opacity: 0,
      },
      { unit: "letter", motion: "trail", overlap: 5, ease: "linear", scale: [0.94, 1.18] },
    ],
  },
  {
    id: "text-scatter",
    name: "Assemble",
    kind: "text-in",
    duration: 1.5,
    animators: [
      {
        unit: "letter",
        motion: "reveal",
        overlap: 10,
        shuffle: true,
        soft: true,
        position: [0.25, -1.1],
        rotation: 55,
        scale: [0.4, 0.4],
        opacity: 0,
      },
    ],
  },
];

export const TEXT_OUT: Recipe[] = [
  {
    id: "text-sink",
    name: "Sink",
    kind: "text-out",
    duration: 0.9,
    animators: [
      { unit: "letter", motion: "reveal", overlap: 8, soft: true, position: [0, 0.75], opacity: 0 },
    ],
  },
  {
    id: "text-fade-out",
    name: "Letter fade out",
    kind: "text-out",
    duration: 0.8,
    animators: [{ unit: "letter", motion: "reveal", overlap: 6, ease: "linear", opacity: 0 }],
  },
  {
    id: "text-blow",
    name: "Blow away",
    kind: "text-out",
    duration: 1,
    animators: [
      {
        unit: "letter",
        motion: "reveal",
        overlap: 8,
        shuffle: true,
        soft: true,
        position: [1.4, -0.9],
        rotation: 60,
        blur: 0.15,
        opacity: 0,
      },
    ],
  },
  {
    id: "text-shrink",
    name: "Shrink",
    kind: "text-out",
    duration: 0.8,
    animators: [
      {
        unit: "letter",
        motion: "reveal",
        overlap: 4,
        backward: true,
        ease: "linear",
        scale: [0, 0],
        opacity: 0,
      },
    ],
  },
  {
    id: "text-blur-out",
    name: "Blur out",
    kind: "text-out",
    duration: 1,
    animators: [
      {
        unit: "letter",
        motion: "reveal",
        overlap: 9,
        shuffle: true,
        ease: "easy",
        blur: 0.45,
        opacity: 0,
      },
    ],
  },
  {
    id: "text-spread",
    name: "Tracking out",
    kind: "text-out",
    duration: 1,
    animators: [
      { unit: "line", motion: "settle", ease: "expoIn", tracking: 0.45, opacity: 0, blur: 0.12 },
    ],
  },
];
