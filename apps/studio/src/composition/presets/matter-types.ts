import type { Layer, Operation } from "@rune/document";
import type { Target } from "./context.ts";

/** A layer that gives off particles or burns. The new layer above it stays an ordinary layer. */
export interface MatterPreset {
  id: string;
  name: string;
  kind: "matter";
  /** Seconds the preview shows. */
  duration: number;
  /** What changes on the layer itself, and the layers to put above it. */
  make(t: Target): { ops: Operation[]; layers: Layer[] };
}

export const MATTER_LABEL = "Matter";
