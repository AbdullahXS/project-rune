import type { Filter } from "./index.ts";

export type Effect = Extract<Filter, { type: "shadow" | "outline" | "glow" }>;
export const EFFECT_TYPES = ["shadow", "glow", "outline"] as const satisfies Effect["type"][];
export const isEffect = (f: Filter): f is Effect =>
  (EFFECT_TYPES as readonly string[]).includes(f.type);
