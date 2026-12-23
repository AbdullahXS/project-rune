import type { FluidProps, FluidSource, LayerOf, Vec2 } from "@rune/document";
import { numberAt, positionAt, type Rgba, vecAt } from "./interpolate.ts";

/**
 * Smoke and fire (ADR-0020, stage 4). A flow needs the moment before, so it is always worked out in
 * the same fixed steps from its beginning; which frames are drawn makes no difference.
 */
export const FLUID_RATE = 60;

/** What the renderer needs to draw a flow at one moment. The flow itself is made of steps. */
export interface FluidField {
  layerId: string;
  /** Composition time of step 0: `start - prewarm` of the layer. */
  begin: number;
  /** Whole steps done at this moment, and the part of the next one, 0 up to 1. */
  steps: number;
  part: number;
  width: number;
  height: number;
  detail: number;
  look: {
    colors: { t: number; v: Rgba }[];
    by: "density" | "heat";
    cover: number;
    light?: { direction: number; amount: number; color: Rgba };
    glow: number;
  };
}

/** Everything that acts on a flow during one step, taken at the step's own time. */
export interface FluidStep {
  time: number;
  lift: number;
  wind: Vec2;
  swirl: number;
  turbulence: number;
  fade: number;
  cool: number;
  slow: number;
  sources: FluidStepSource[];
}
export interface FluidStepSource {
  /** The ellipse, in pixels of the layer; unused with `layerId`. */
  position: Vec2;
  size: Vec2;
  layerId?: string;
  amount: number;
  heat: number;
  push: Vec2;
}

export function fluidMoment(begin: number, time: number): { steps: number; part: number } {
  const done = Math.max(0, (time - begin) * FLUID_RATE);
  const steps = Math.floor(done + 1e-4);
  return { steps, part: Math.max(0, done - steps) };
}

/** Step `n` leads from step `n` to `n + 1`. */
export function fluidStepAt(props: FluidProps, begin: number, n: number): FluidStep {
  const time = begin + n / FLUID_RATE;
  return {
    time,
    lift: numberAt(props.lift, time),
    wind: vecAt(props.wind, time),
    swirl: numberAt(props.swirl, time),
    turbulence: numberAt(props.turbulence, time),
    fade: numberAt(props.fade, time),
    cool: numberAt(props.cool, time),
    slow: numberAt(props.slow, time),
    sources: props.sources.filter((s) => !s.off).map((s) => sourceAt(s, time)),
  };
}

const sourceAt = (s: FluidSource, t: number): FluidStepSource => ({
  position: positionAt(s.position, t),
  size: vecAt(s.size, t),
  ...(s.layerId && { layerId: s.layerId }),
  amount: numberAt(s.amount, t),
  heat: numberAt(s.heat, t),
  push: vecAt(s.push, t),
});

/** Everything but the look: while this stays the same, steps already worked out can be kept. */
export function fluidSettings(layer: LayerOf<"fluid">): string {
  const { look: _, ...flow } = layer.props;
  return JSON.stringify([layer.start, flow]);
}
