import {
  createComposition,
  createDocument,
  createFluidSource,
  createLayer,
  type LayerProps,
  sequentialIds,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  type EmitterPoints,
  FLUID_RATE,
  fluidSettings,
  fluidStepAt,
  frameAt,
  PARTICLE_STRIDE,
  type ParticleField,
  particlesAt,
} from "../src/index.ts";

const field = (time: number, set: Partial<LayerProps<"particles">> = {}, begin = 0) => {
  const comp = createComposition({ ids: sequentialIds(), duration: 60 });
  const { props } = createLayer(comp, "particles", { ids: sequentialIds(), props: set });
  const f: ParticleField = {
    layerId: "l",
    begin,
    time,
    props,
    colors: [{ t: 0, v: [1, 1, 1, 1] }],
  };
  return f;
};
const rows = (b: { count: number; data: Float32Array }) =>
  Array.from({ length: b.count }, (_, i) => [
    ...b.data.slice(i * PARTICLE_STRIDE, (i + 1) * PARTICLE_STRIDE),
  ]);
const still = { speed: [0, 0] as [number, number], opacityOverLife: [{ t: 0, v: 1 }] };

describe("particles", () => {
  it("draws a frame the same whether or not others came before it", () => {
    const set = { turbulence: { amount: { v: 80 }, scale: 200, speed: 0.5 }, drag: 0.4 };
    const direct = particlesAt(field(40, set));
    const f = field(0, set);
    for (let t = 0; t < 40; t += 1.3) particlesAt({ ...f, time: t });
    expect(rows(particlesAt({ ...f, time: 40 }))).toEqual(rows(direct));
    expect(direct.count).toBeGreaterThan(50);
  });

  it("gives off as many as the area under an animated rate, whatever moment is asked for", () => {
    const rate = {
      v: 0,
      keys: [
        { t: 0, v: 0 },
        { t: 2, v: 200 },
        { t: 3, v: 200, hold: true },
        { t: 4, v: 0 },
      ],
    };
    const count = (t: number) => particlesAt(field(t, { ...still, rate, life: [100, 100] })).count;
    expect(count(1)).toBe(50);
    expect(count(2)).toBe(200);
    expect(count(4)).toBe(600);
    expect(count(30)).toBe(600);
  });

  it("keeps every particle on its own way: none appears or jumps in the middle of its life", () => {
    const set = { rate: { v: 3000 }, max: 500, life: [1, 2] as [number, number], ...still };
    const shape = { kind: "box" as const, size: { v: [1000, 1000] as [number, number] } };
    const f = field(5, { ...set, emitter: { shape, position: { v: [0, 0] } } });
    const at = (time: number) =>
      new Set(rows(particlesAt({ ...f, time })).map((r) => `${r[0]},${r[1]}`));
    const [a, b, c] = [at(5), at(5.2), at(5.4)];
    expect(a.size).toBeGreaterThan(400);
    expect(a.size).toBeLessThan(600);
    for (const p of a) if (c.has(p)) expect(b.has(p)).toBe(true);
  });

  it("slows down by drag and falls by gravity as physics has it", () => {
    const one = (set: Partial<LayerProps<"particles">>) =>
      rows(
        particlesAt(
          field(2, {
            ...set,
            rate: { v: 0 },
            bursts: [{ t: 0, count: 1 }],
            life: [9, 9],
            direction: { v: 0 },
            spread: { v: 0 },
          }),
        ),
      )[0] as number[];
    expect(one({ speed: [100, 100], gravity: [0, 50] }).slice(0, 2)).toEqual([200, 100]);
    expect(one({ speed: [100, 100], drag: 1 })[0]).toBeCloseTo(100 * (1 - Math.exp(-2)), 3);
  });

  it("changes nothing when a layer is cut in two", () => {
    const set = { bursts: [{ t: 0.5, count: 9 }], rate: { v: 40 } };
    const comp = createComposition({ ids: sequentialIds(), duration: 10 });
    const doc = createDocument({ name: "T" });
    const a = createLayer(comp, "particles", { props: set });
    const b = { ...a, start: 2, props: { ...a.props, prewarm: 2 } };
    const seen = [a, b].map((l) => {
      const c = { ...comp, layers: { [l.id]: l }, layerOrder: [l.id] };
      const content = frameAt(doc, c, 2.5).layers[0]?.content;
      return content?.type === "particles" ? rows(particlesAt(content.field)) : [];
    });
    expect(seen[0]?.length).toBeGreaterThan(20);
    expect(seen[1]).toEqual(seen[0]);
  });

  it("leaves a layer only where the line has got to, and takes its colours", () => {
    const n = 1000;
    const points: EmitterPoints = {
      places: Float32Array.from({ length: n * 2 }, (_, i) => (i % 2 ? 0 : i / 2)),
      colors: Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 === 1 ? 0 : 1)),
      along: Float32Array.from({ length: n }, (_, i) => i / n),
    };
    const emitter = (progress: number): LayerProps<"particles">["emitter"] => ({
      position: { v: [0, 0] },
      shape: {
        kind: "layer",
        layerId: "l_source01",
        from: "area",
        color: true,
        sweep: { direction: 0, progress: { v: progress }, width: 0.1 },
      },
    });
    const at = (k: number) =>
      rows(particlesAt(field(5, { ...still, emitter: emitter(k) }), points));
    const middle = at(0.5);
    expect(middle.length).toBeGreaterThan(50);
    for (const r of middle) {
      expect(r[0]).toBeGreaterThanOrEqual(449);
      expect(r[0]).toBeLessThanOrEqual(551);
      expect(r.slice(4, 7)).toEqual([1, 0, 1]);
    }
    expect(at(0)).toEqual([]);
    expect(at(1)).toEqual([]);
    expect(particlesAt(field(5, { emitter: emitter(0.5) })).count).toBe(0);
  });
});

describe("fluids", () => {
  it("counts the same fixed steps at any frame rate, also after a cut", () => {
    const comp = createComposition({ ids: sequentialIds(), duration: 10 });
    const doc = createDocument({ name: "T" });
    const a = createLayer(comp, "fluid", { props: { sources: [createFluidSource()] } });
    const at = (l: typeof a, t: number) => {
      const c = { ...comp, layers: { [l.id]: l }, layerOrder: [l.id] };
      const content = frameAt(doc, c, t).layers[0]?.content;
      if (content?.type !== "fluid") throw new Error("no fluid");
      return content.field;
    };
    expect(at(a, 1).steps).toBe(FLUID_RATE);
    expect(at(a, 1 + 1 / 24).part).toBeCloseTo(0.5, 6);
    const cut = { ...a, start: 1, props: { ...a.props, prewarm: 1 } };
    expect(at(cut, 1.5)).toEqual(at(a, 1.5));
  });

  it("keeps finished steps when only the look changes", () => {
    const comp = createComposition({ ids: sequentialIds() });
    const a = createLayer(comp, "fluid");
    const look = { ...a.props.look, cover: { v: 9 } };
    expect(fluidSettings({ ...a, props: { ...a.props, look } })).toBe(fluidSettings(a));
    expect(fluidSettings({ ...a, props: { ...a.props, swirl: { v: 1 } } })).not.toBe(
      fluidSettings(a),
    );
    const lift = {
      v: 0,
      keys: [
        { t: 0, v: 0 },
        { t: 1, v: 60 },
      ],
    };
    expect(fluidStepAt({ ...a.props, lift }, 0, 30).lift).toBeCloseTo(30);
  });
});
