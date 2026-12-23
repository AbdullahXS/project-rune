import {
  commit,
  createFluidSource,
  createLayer,
  type Layer,
  type LayerOf,
  type Operation,
  type RuneDocument,
} from "@rune/document";
import { particlesAt } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { splitLayers, trimLayers, writeValue } from "../edits.ts";
import { applyPreset, fits } from "../presets/apply.ts";
import { MATTER_PRESETS } from "../presets/builtin/index.ts";
import { buildPreview } from "../presets/preview.ts";
import { layerProps, propAt, valueAt } from "../properties.ts";
import { sample } from "../testing.ts";
import { FLUID_LOOKS, fluidLayer } from "./fluid-looks.ts";
import { PARTICLE_LOOKS, particleLayer } from "./particle-looks.ts";
import { placesOf } from "./props.ts";

const compOf = (doc: RuneDocument, id: string) => {
  const comp = doc.compositions?.[id];
  if (!comp) throw new Error("no composition");
  return comp;
};
const run = (doc: RuneDocument, ops: Operation[]) => {
  const made = commit(doc, ops, { actor: "user" });
  if (!made.ok) throw new Error(made.error.message);
  return made.doc;
};
function withLayer(make: (comp: ReturnType<typeof compOf>) => Layer) {
  const { doc, compId, ids } = sample();
  const layer = make(compOf(doc, compId));
  const next = run(doc, [
    { type: "layer.add", params: { compositionId: compId, layers: [layer] } },
  ]);
  return { doc: next, compId, id: layer.id, others: ids };
}
const particles = () =>
  withLayer((c) => createLayer(c, "particles", { start: 1, end: 4 }) as Layer);
const smoke = () =>
  withLayer(
    (c) =>
      createLayer(c, "fluid", {
        start: 1,
        end: 4,
        props: { sources: [createFluidSource()] },
      }) as Layer,
  );

describe("cutting particles and smoke", () => {
  it.each([["particles", particles] as const, ["smoke", smoke] as const])(
    "%s go on in the second part as if nothing had been cut",
    (_, make) => {
      const { doc, compId, id } = make();
      const { ops, ids } = splitLayers(compOf(doc, compId), [id], 2.5);
      const after = compOf(run(doc, ops), compId);
      const [first, second] = [after.layers[id], after.layers[ids[0] as string]] as [
        LayerOf<"particles">,
        LayerOf<"particles">,
      ];
      expect(first.end).toBe(2.5);
      expect(second.start).toBe(2.5);
      expect(second.start - (second.props.prewarm ?? 0)).toBe(1);
    },
  );

  it("shows the same particles on both sides of the cut", () => {
    const { doc, compId, id } = particles();
    const { ops, ids } = splitLayers(compOf(doc, compId), [id], 2.5);
    const after = compOf(run(doc, ops), compId);
    const at = (layer: LayerOf<"particles">) =>
      particlesAt({
        props: layer.props,
        layerId: layer.id,
        begin: layer.start - (layer.props.prewarm ?? 0),
        time: 3,
        colors: [{ t: 0, v: [1, 1, 1, 1] }],
      });
    const whole = at(compOf(doc, compId).layers[id] as LayerOf<"particles">);
    const cut = at(after.layers[ids[0] as string] as LayerOf<"particles">);
    expect(whole.count).toBeGreaterThan(20);
    expect([...cut.data]).toEqual([...whole.data]);
  });

  it("trims the start without starting over, and an earlier start uses the time already run", () => {
    const { doc, compId, id } = particles();
    const later = run(doc, trimLayers(compOf(doc, compId), [id], "start", 2));
    const layer = compOf(later, compId).layers[id] as LayerOf<"particles">;
    expect([layer.start, layer.props.prewarm]).toEqual([2, 1]);
    const back = run(later, trimLayers(compOf(later, compId), [id], "start", 0));
    const first = compOf(back, compId).layers[id] as LayerOf<"particles">;
    expect([first.start, first.props.prewarm]).toEqual([0, 0]);
  });
});

describe("values", () => {
  it("offers every animated value under one path that can be written and read again", () => {
    for (const make of [particles, smoke]) {
      const { doc, compId, id } = make();
      const layer = compOf(doc, compId).layers[id] as Layer;
      const own = layerProps(layer).filter((p) => p.path.startsWith("props."));
      expect(own.length).toBeGreaterThan(3);
      for (const prop of own) {
        if (prop.kind !== "number") continue;
        const next = run(
          doc,
          writeValue(compOf(doc, compId), { layerId: id, path: prop.path }, 2, 1),
        );
        const now = propAt(compOf(next, compId).layers[id] as Layer, prop.path);
        expect(now && valueAt(next, now, 2)).toBe(1);
      }
      expect(placesOf(layer).length).toBe(1);
    }
  });
});

describe("ready-made particles", () => {
  it.each(PARTICLE_LOOKS.map((l) => [l.name, l] as const))("%s fit any frame", (_, look) => {
    for (const [width, height] of [
      [1920, 1080],
      [1080, 1920],
      [400, 400],
    ] as const) {
      const { doc, compId } = withLayer((c) => {
        const { type, ...set } = particleLayer(look, { width, height });
        return createLayer({ ...c, width, height }, type, set) as Layer;
      });
      const layer = Object.values(compOf(doc, compId).layers).find((l) => l.type === "particles");
      const batch = particlesAt({
        props: (layer as LayerOf<"particles">).props,
        layerId: "l_test000",
        begin: 0,
        time: look.id === "snow" ? 10 : 1,
        colors: [{ t: 0, v: [1, 1, 1, 1] }],
      });
      expect(batch.count).toBeGreaterThan(10);
      expect(batch.count).toBeLessThan(5000);
    }
  });
});

describe("ready-made smoke and fire", () => {
  it.each(FLUID_LOOKS.map((l) => [l.name, l] as const))("%s fits any frame", (_, look) => {
    for (const [width, height] of [
      [1920, 1080],
      [1080, 1920],
      [400, 400],
    ] as const) {
      const { doc, compId, id } = withLayer((c) => {
        const { type, ...set } = fluidLayer(look, { width, height }, 1);
        return createLayer({ ...c, width, height }, type, { ...set, start: 1 }) as Layer;
      });
      const { props } = compOf(doc, compId).layers[id] as LayerOf<"fluid">;
      expect(props.width).toBeGreaterThanOrEqual(width);
      for (const { position } of props.sources) {
        expect(Math.abs(position.v[0])).toBeLessThan(props.width / 2);
        expect(Math.abs(position.v[1])).toBeLessThan(props.height / 2);
      }
    }
  });
});

describe("matter presets", () => {
  const target = (doc: RuneDocument, compId: string, id: string, time = 1) => ({
    doc,
    comp: compOf(doc, compId),
    layer: compOf(doc, compId).layers[id] as Layer,
    time,
    box: { x: -200, y: -200, width: 400, height: 400 },
  });

  it.each(MATTER_PRESETS.map((p) => [p.name, p] as const))(
    "%s puts a linked layer right above, and the source stays itself",
    (_, preset) => {
      const { doc, compId, ids } = sample();
      const [bottom] = ids as [string];
      const before = compOf(doc, compId).layers[bottom] as Layer;
      const { ops, skipped } = applyPreset(preset, target(doc, compId, bottom));
      expect(skipped).toEqual([]);
      const comp = compOf(run(doc, ops), compId);
      const made = comp.layers[comp.layerOrder[1] as string] as Layer;
      expect(made.start).toBe(1);
      expect(JSON.stringify(made.props)).toContain(bottom);
      expect(comp.layers[bottom]?.props).toEqual(before.props);
      const preview = buildPreview(
        doc,
        compOf(doc, compId),
        before,
        { x: -200, y: -200, width: 400, height: 400 },
        preset,
      );
      expect(preview?.doc.compositions?.[compId]?.layerOrder.length).toBe(2);
    },
  );

  it("does not suit sound, controllers or particles", () => {
    const { doc, compId, id } = particles();
    const layer = compOf(doc, compId).layers[id] as Layer;
    for (const preset of MATTER_PRESETS) expect(fits(preset, layer)).toBe(false);
  });
});
