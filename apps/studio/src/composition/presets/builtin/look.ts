import type { Recipe } from "../types.ts";

/** Stacks of effects: a finish for a layer, or for everything under an adjustment layer. */

const look = (id: string, name: string, effects: NonNullable<Recipe["effects"]>): Recipe => ({
  id,
  name,
  kind: "look",
  duration: 0,
  effects,
});

export const LOOKS: Recipe[] = [
  look("look-film", "Film grade", [
    { type: "colorWheels", params: { liftAmount: 0.35, gainAmount: 0.4 } },
    { type: "adjust", params: { contrast: 0.12, saturation: -0.08 } },
    { type: "grain", params: { amount: 0.11, size: 1.6 } },
    { type: "vignette", params: { amount: 0.35, radius: 0.8 } },
  ]),
  look("look-noir", "Noir", [
    { type: "adjust", params: { saturation: -1, contrast: 0.18 } },
    { type: "levels", params: { inBlack: 0.02, inWhite: 0.9, gamma: 1.25 } },
    { type: "grain", params: { amount: 0.18, size: 1.8 } },
    { type: "vignette", params: { amount: 0.4 } },
  ]),
  look("look-print", "Print", [
    { type: "adjust", params: { saturation: 0.25, contrast: 0.1 } },
    { type: "halftone", params: { size: 15, angle: 22, mode: "color" } },
    { type: "grain", params: { amount: 0.08, size: 2.4 } },
  ]),
  look("look-glitch", "Broadcast glitch", [
    { type: "chromaticAberration", params: { amount: 12, mode: "linear" } },
    { type: "glitch", params: { amount: 36, slices: 28, split: 12 } },
    { type: "scanlines", params: { spacing: 5, strength: 0.28 } },
  ]),
  look("look-glass", "Liquid glass", [
    {
      type: "glass",
      params: { blur: 26, refraction: 56, edge: 44, rim: 1.1, tintAmount: 0.1, saturation: 0.35 },
    },
    { type: "dropShadow", params: { opacity: 0.35, distance: 22, radius: 48 } },
  ]),
  look("look-neon", "Neon", [
    { type: "innerGlow", params: { color: "#ffffff", intensity: 0.8, radius: 12 } },
    { type: "glow", params: { threshold: 0.2, radius: 24, intensity: 1.6, tint: "#38d6ff" } },
    { type: "glow", params: { threshold: 0.15, radius: 110, intensity: 1, tint: "#7b5cff" } },
  ]),
  look("look-golden", "Golden hour", [
    { type: "adjust", params: { temperature: 0.35, exposure: 0.1, saturation: 0.1 } },
    { type: "lightLeak", params: { amount: 0.9, scale: 1.2 } },
    { type: "glow", params: { threshold: 0.65, radius: 60, intensity: 0.6, tint: "#ffd9a0" } },
  ]),
  look("look-duotone", "Duotone", [
    {
      type: "gradientMap",
      params: { dark: "#1b1150", mid: "#c2437a", light: "#ffd9a0", amount: 1 },
    },
    { type: "grain", params: { amount: 0.07 } },
  ]),
  look("look-long", "Long shadow", [
    { type: "longShadow", params: { angle: 45, length: 240, opacity: 0.4, fade: 1 } },
  ]),
];
