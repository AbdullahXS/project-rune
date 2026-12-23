import type { Animated, Layer } from "@rune/document";
import type { Prop, PropKind } from "../properties.ts";

/** The animatable values of particles and of smoke, for the timeline and the inspector. */

type Extra = Partial<Pick<Prop, "min" | "max" | "scale" | "unit" | "step" | "axes">>;

const XY: [string, string] = ["X", "Y"];
const WH: [string, string] = ["W", "H"];
const percent = { min: 0, max: 1, scale: 100, unit: "%" } as const;
const perSecond = { min: 0, max: 100, scale: 100, unit: "%" } as const;

export function simulationProps(layer: Layer): Prop[] {
  const out: Prop[] = [];
  const into =
    (group: string) =>
    (
      path: string,
      label: string,
      kind: PropKind,
      anim: Animated<unknown> | undefined,
      extra: Extra = {},
    ) => {
      if (anim)
        out.push({ path: `props.${path}`, label, kind, group, anim, fallback: anim.v, ...extra });
    };
  if (layer.type === "particles") {
    const p = layer.props;
    const { shape } = p.emitter;
    const emitter = into("Emitter");
    emitter("emitter.position", "Position", "position", p.emitter.position, { axes: XY });
    if (shape.kind === "box" || shape.kind === "ellipse") {
      emitter("emitter.shape.size", "Size", "vec2", shape.size, { min: 0, axes: WH });
    }
    if (shape.kind === "path") emitter("emitter.shape.path", "Path", "path", shape.path);
    if (shape.kind === "layer") {
      emitter("emitter.shape.sweep.progress", "Sweep", "number", shape.sweep?.progress, percent);
    }
    const add = into("Particles");
    add("rate", "Per second", "number", p.rate, { min: 0, max: 50000 });
    add("direction", "Direction", "number", p.direction, { unit: "°" });
    add("spread", "Spread", "number", p.spread, { min: 0, max: 360, unit: "°" });
    add("turbulence.amount", "Turbulence", "number", p.turbulence?.amount, { min: 0, max: 10000 });
  }
  if (layer.type === "fluid") {
    const p = layer.props;
    for (const s of p.sources) {
      const add = into(s.name);
      const at = `sources.${s.id}`;
      if (!s.layerId) {
        add(`${at}.position`, "Position", "position", s.position, { axes: XY });
        add(`${at}.size`, "Size", "vec2", s.size, { min: 0, axes: WH });
      }
      add(`${at}.amount`, "Amount", "number", s.amount, { min: 0, max: 100, step: 0.1 });
      add(`${at}.heat`, "Heat", "number", s.heat, { min: 0, max: 100, step: 0.1 });
      add(`${at}.push`, "Push", "vec2", s.push, { axes: XY });
    }
    const flow = into("Flow");
    flow("lift", "Lift", "number", p.lift);
    flow("wind", "Wind", "vec2", p.wind, { axes: XY });
    flow("swirl", "Swirl", "number", p.swirl, percent);
    flow("turbulence", "Turbulence", "number", p.turbulence, { min: 0, max: 10000 });
    flow("fade", "Fade", "number", p.fade, perSecond);
    flow("cool", "Cooling", "number", p.cool, perSecond);
    flow("slow", "Slowing", "number", p.slow, perSecond);
    const look = into("Look");
    const { light } = p.look;
    look("look.cover", "Density", "number", p.look.cover, { min: 0, max: 100, step: 0.1 });
    look("look.glow", "Glow", "number", p.look.glow, { min: 0, max: 100, step: 0.1 });
    look("look.light.direction", "Light from", "number", light?.direction, { unit: "°" });
    look("look.light.amount", "Light", "number", light?.amount, percent);
    look("look.light.color", "Light colour", "color", light?.color);
  }
  return out;
}

/** Places in a layer's own pixels that can be dragged on the stage. */
export const placesOf = (layer: Layer): Prop[] =>
  layer.type === "particles" || layer.type === "fluid"
    ? simulationProps(layer).filter((p) => p.kind === "position")
    : [];
