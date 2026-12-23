import {
  createFluidSource,
  createLayer,
  type Keyframe,
  type LayerOf,
  type Mask,
  type ParticlesProps,
} from "@rune/document";
import { numberAt, snapToFrame } from "@rune/motion";
import { setOp } from "../../edits.ts";
import { type Box, rectPath } from "../../geometry.ts";
import { burning } from "../../simulation/fluid-looks.ts";
import { type ParticleLook, particleLayer, pixelsFor } from "../../simulation/particle-looks.ts";
import { idsOf, shownSize, type Target } from "../context.ts";
import type { MatterPreset } from "../matter-types.ts";

/** Words and pictures that turn to dust, throw sparks or melt. */

const EDGE = 0.16;

/** From the playhead on, or from the start of the layer when it is not on screen there. */
function beginning(t: Target): number {
  const { layer, comp } = t;
  const inside = t.time >= layer.start && t.time < layer.end - 1 / comp.fps;
  return snapToFrame(inside ? t.time : layer.start, comp.fps);
}

/** A layer of particles that come off the target. */
function off(
  t: Target,
  look: ParticleLook,
  shape: Omit<Extract<ParticlesProps["emitter"]["shape"], { kind: "layer" }>, "kind" | "layerId">,
  [start, end]: [number, number],
): LayerOf<"particles"> {
  const { comp, layer } = t;
  // Grains are small beside the layer they come off, so they are sized by it: 1 at 330 px high.
  const frame = t.frame ?? comp;
  const [wide, high] = shownSize(t);
  const size = Math.min(1.6, Math.max(0.3, high / pixelsFor(frame)(330)));
  const { type, props, ...set } = particleLayer(
    look,
    { width: frame.width * size, height: frame.height * size },
    t.ids,
  );
  // As dense on a long line as on a short one.
  const rate = Math.min(3, Math.max(0.35, wide / high / 3)) * (props.rate?.v ?? 0);
  return createLayer(comp, type, {
    ...set,
    name: `${layer.name} ${look.name.toLowerCase()}`.slice(0, 120),
    start,
    end: Math.max(start + 1 / comp.fps, Math.min(comp.duration, snapToFrame(end, comp.fps))),
    ids: idsOf(t),
    props: {
      ...props,
      rate: { v: Math.round(rate) },
      emitter: { shape: { kind: "layer", layerId: layer.id, ...shape }, position: { v: [0, 0] } },
    },
  });
}

/**
 * What the line has not passed yet: a soft-edged box that shrinks with it. The box is much taller
 * and longer than the layer, so words may still change.
 */
function standing(t: Target, start: number, seconds: number): Mask {
  const { box } = t;
  const soft = Math.max(2, box.width * EDGE * 0.25);
  const spare = Math.max(box.height, box.width) + soft * 2;
  const left = (line: number): Box => {
    const x = box.x + box.width * line;
    return {
      x,
      y: box.y - spare,
      width: box.x + box.width + spare - x,
      height: box.height + 2 * spare,
    };
  };
  const key = (at: number, line: number): Keyframe<ReturnType<typeof rectPath>> => ({
    t: snapToFrame(at, t.comp.fps),
    v: rectPath(left(line)),
  });
  // The edge runs in the middle of the line, which starts before the layer and ends past it.
  const first = key(start, -EDGE / 2);
  return {
    id: idsOf(t)("m"),
    name: "Still standing",
    mode: t.layer.masks.length ? "intersect" : "add",
    path: { v: first.v, keys: [first, key(start + seconds, 1 + EDGE / 2)] },
    feather: { v: Math.round(soft) },
    expansion: { v: 0 },
    opacity: { v: 1 },
  };
}

const DUST: ParticleLook = {
  id: "to-dust",
  name: "Dust",
  props: (_, px) => ({
    rate: { v: 12000 },
    life: [0.7, 2.4],
    speed: [px(20), px(180)],
    direction: { v: -20 },
    spread: { v: 70 },
    gravity: [px(50), -px(36)],
    turbulence: { amount: { v: px(76) }, scale: px(140), speed: 0.5 },
    size: [px(1.8), px(4.6)],
    sizeOverLife: [
      { t: 0.5, v: 1 },
      { t: 1, v: 0.3 },
    ],
    opacityOverLife: [
      { t: 0.4, v: 1 },
      { t: 1, v: 0 },
    ],
    colorOverLife: [{ t: 0, v: "#ffffff" }],
    look: { kind: "circle", softness: 0.2 },
    max: 40000,
  }),
};

const SPARKS: ParticleLook = {
  id: "edge-sparks",
  name: "Sparks",
  motionBlur: true,
  glow: { radius: 40, threshold: 0.3 },
  props: (_, px) => ({
    rate: { v: 700 },
    life: [0.3, 1.1],
    speed: [px(120), px(620)],
    direction: { v: -90 },
    spread: { v: 150 },
    gravity: [0, px(1300)],
    drag: 1.2,
    size: [px(2), px(5)],
    look: { kind: "streak", length: 0.05 },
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
};

const MELT: ParticleLook = {
  id: "melt",
  name: "Drops",
  props: (_, px) => ({
    rate: { v: 26 },
    life: [1.6, 3],
    speed: [0, px(20)],
    direction: { v: 90 },
    spread: { v: 40 },
    gravity: [0, px(260)],
    size: [px(16), px(46)],
    sizeOverLife: [
      { t: 0, v: 0 },
      { t: 0.25, v: 1 },
      { t: 1, v: 0.7 },
    ],
    opacityOverLife: [{ t: 0, v: 1 }],
    colorOverLife: [{ t: 0, v: "#ffffff" }],
    look: { kind: "liquid", merge: 0.85 },
  }),
};

/** A look that does not depend on time sits on the target for as long as it is there. */
const lasting = (t: Target): [number, number] => [beginning(t), t.layer.end];

/** A wide layer takes longer to go. */
const seconds = (t: Target) => 1.4 + 1.4 * Math.min(1, shownSize(t)[0] / (t.frame ?? t.comp).width);

export const MATTER: readonly MatterPreset[] = [
  {
    id: "matter-dust",
    name: "To dust",
    kind: "matter",
    duration: 4,
    make(t) {
      const start = beginning(t);
      const length = seconds(t);
      const sweep = {
        // The box turns with the layer, so the line does too.
        direction: Math.round(numberAt(t.layer.transform.rotation, start)),
        width: EDGE,
        progress: {
          v: 0,
          keys: [
            { t: start, v: 0 },
            { t: snapToFrame(start + length, t.comp.fps), v: 1 },
          ],
        },
      };
      return {
        layers: [off(t, DUST, { from: "area", color: true, sweep }, [start, start + length + 2.5])],
        ops: [setOp(t.comp, t.layer.id, "masks", [...t.layer.masks, standing(t, start, length)])],
      };
    },
  },
  {
    id: "matter-sparks",
    name: "Sparks off the edges",
    kind: "matter",
    duration: 3,
    make: (t) => ({ ops: [], layers: [off(t, SPARKS, { from: "edge" }, lasting(t))] }),
  },
  {
    id: "matter-fire",
    name: "On fire",
    kind: "matter",
    duration: 3,
    make(t) {
      const { comp, layer } = t;
      const [start, end] = lasting(t);
      const fire = createLayer(comp, "fluid", {
        name: `${layer.name} fire`.slice(0, 120),
        start,
        end,
        ids: idsOf(t),
        props: {
          ...burning(pixelsFor(t.frame ?? comp), shownSize(t)[1]),
          seed: 9,
          width: comp.width,
          height: comp.height,
          sources: [
            createFluidSource(
              {
                name: layer.name,
                layerId: layer.id,
                amount: { v: 1.2 },
                // It catches fire instead of being alight at once.
                heat: {
                  v: 0,
                  keys: [
                    { t: start, v: 0 },
                    { t: snapToFrame(start + 0.6, comp.fps), v: 5 },
                  ],
                },
              },
              idsOf(t),
            ),
          ],
        },
      });
      return { ops: [], layers: [fire] };
    },
  },
  {
    id: "matter-melt",
    name: "Dripping",
    kind: "matter",
    duration: 4,
    make: (t) => ({
      ops: [],
      layers: [off(t, MELT, { from: "area", color: true }, lasting(t))],
    }),
  },
];
