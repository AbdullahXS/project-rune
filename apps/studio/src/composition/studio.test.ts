// @vitest-environment jsdom
import { commit, createLayer, type LayerOf, type Operation, sequentialIds } from "@rune/document";
import { beforeEach, describe, expect, it } from "vitest";
import { effectGroups } from "./effect-options.ts";
import { pointValue } from "./effect-points.ts";
import { createLibrary, freeName } from "./presets/storage.ts";
import { sample } from "./testing.ts";
import {
  addAnimator,
  duplicateAnimator,
  moveAnimator,
  removeAnimator,
  removeTextPath,
  setTextPath,
  textPath,
  toggleOperator,
} from "./type-edits.ts";

function scene() {
  const made = sample(["Card"]);
  const comp = made.doc.compositions?.[made.compId];
  if (!comp) throw new Error("no composition");
  const text = createLayer(comp, "text", { ids: sequentialIds() });
  let doc = made.doc;
  const run = (ops: Operation[]) => {
    const result = commit(doc, ops, { actor: "user" });
    if (!result.ok) throw new Error(result.error.message);
    doc = result.doc;
  };
  run([{ type: "layer.add", params: { compositionId: comp.id, layers: [text] } }]);
  const now = () => {
    const c = doc.compositions?.[made.compId];
    if (!c) throw new Error("no composition");
    return {
      comp: c,
      text: c.layers[text.id] as LayerOf<"text">,
      card: c.layers[made.ids[0] as string] as LayerOf<"shape">,
    };
  };
  return { run, now };
}

describe("text animators", () => {
  it("are added, duplicated, reordered and removed", () => {
    const { run, now } = scene();
    const ids = sequentialIds();
    const names = () => now().text.props.animators?.map((a) => a.name);
    const first = addAnimator(now().comp, now().text, "position", 120, ids);
    run(first.ops);
    run(addAnimator(now().comp, now().text, "opacity", 120, ids).ops);
    expect(names()).toEqual(["Animator 1", "Animator 2"]);
    run(duplicateAnimator(now().comp, now().text, first.id, ids));
    expect(names()).toEqual(["Animator 1", "Animator 3", "Animator 2"]);
    run(moveAnimator(now().comp, now().text, first.id, 1));
    expect(names()).toEqual(["Animator 3", "Animator 1", "Animator 2"]);
    expect(moveAnimator(now().comp, now().text, first.id, -1)).toHaveLength(1);
    for (const a of now().text.props.animators ?? [])
      run(removeAnimator(now().comp, now().text, a.id));
    expect(now().text.props.animators).toBeUndefined();
  });
});

describe("text on a path", () => {
  it.each(["circle", "wave", "line"] as const)("starts from a %s and comes off", (shape) => {
    const { run, now } = scene();
    const path = textPath(shape, 400, 120, now().comp);
    run(setTextPath(now().comp, now().text.id, path));
    expect(now().text.props.path?.v.closed).toBe(shape === "circle");
    expect(now().text.props.pathOffset?.v).toBe(0);
    run(removeTextPath(now().comp, now().text.id));
    expect(now().text.props.path).toBeUndefined();
    expect(now().text.props.pathOffset).toBeUndefined();
  });
});

describe("shape operators", () => {
  it.each(["trim", "dash", "wiggle", "repeat"] as const)("switches %s on and off", (kind) => {
    const { run, now } = scene();
    run(toggleOperator(now().comp, now().card, kind, true));
    expect(now().card.props[kind]).toBeDefined();
    // Dashes lie on an outline, so one comes with them.
    if (kind === "dash") expect(now().card.props.strokeWidth.v).toBeGreaterThan(0);
    run(toggleOperator(now().comp, now().card, kind, false));
    expect(now().card.props[kind]).toBeUndefined();
  });
});

describe("effects", () => {
  it("are grouped and searched", () => {
    const all = effectGroups("");
    expect(all.map((g) => g.group)).toEqual(expect.arrayContaining(["Stylise", "Generate"]));
    expect(all.flatMap((g) => g.types).length).toBeGreaterThanOrEqual(40);
    expect(effectGroups("flare").flatMap((g) => g.types)).toEqual(["lensFlare"]);
    expect(effectGroups("zzzz")).toEqual([]);
  });

  it("stores a dragged point as a fraction of the frame", () => {
    expect(pointValue({ width: 1920, height: 1080 }, [480, 810])).toEqual([0.25, 0.75]);
  });
});

describe("own preset library", () => {
  const preset = {
    format: "rune.preset" as const,
    version: 1 as const,
    name: "Mine",
    kind: "look" as const,
    duration: 1,
    effects: [{ type: "adjust" as const, params: {} }],
  };

  beforeEach(() => localStorage.clear());

  it("finds free names", () => {
    expect(freeName(["A", "A 2"], "A")).toBe("A 3");
    expect(freeName([], "A")).toBe("A");
  });

  it("ignores damaged storage", () => {
    localStorage.setItem("rune.presets", "{not json");
    localStorage.setItem("rune.preset-favourites", '{"a":1}');
    const state = createLibrary().getState();
    expect(state.own).toEqual([]);
    expect(state.favourites).toEqual([]);
    localStorage.setItem("rune.presets", '[null,{"name":3},"x"]');
    expect(createLibrary().getState().own).toEqual([]);
  });

  it("keeps, renames, stars and removes across a reload", () => {
    const library = createLibrary();
    expect(library.getState().add(preset)).toBeNull();
    expect(library.getState().add(preset)).toBeNull();
    expect(
      createLibrary()
        .getState()
        .own.map((p) => p.name),
    ).toEqual(["Mine", "Mine 2"]);
    library.getState().toggleFavourite("own:Mine");
    expect(library.getState().rename("Mine", "Mine 2")).not.toBeNull();
    expect(library.getState().rename("Mine", "Warm")).toBeNull();
    expect(createLibrary().getState().favourites).toEqual(["own:Warm"]);
    library.getState().remove("Warm");
    const reloaded = createLibrary().getState();
    expect(reloaded.own.map((p) => p.name)).toEqual(["Mine 2"]);
    expect(reloaded.favourites).toEqual([]);
  });
});
