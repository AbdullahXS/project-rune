// @vitest-environment jsdom
import { commit, createLayer, type LayerOf, type Operation, sequentialIds } from "@rune/document";
import { beforeEach, describe, expect, it } from "vitest";
import type { RecordStore } from "../platform/types.ts";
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

  /** The device's store, as it is after a restart too. */
  const device = () => {
    const kept = new Map<string, unknown>();
    const at = (collection: string, key: string) => `${collection}_${key}`;
    const records: RecordStore = {
      collections: async () => [...new Set([...kept.keys()].map((k) => k.split("_")[0] ?? ""))],
      list: async (collection) =>
        [...kept]
          .filter(([k]) => k.startsWith(`${collection}_`))
          .map(([k, value]) => ({ key: k.slice(collection.length + 1), value })),
      get: async (collection, key) => kept.get(at(collection, key)),
      put: async (collection, key, value) => void kept.set(at(collection, key), value),
      remove: async (collection, key) => void kept.delete(at(collection, key)),
    };
    const open = async () => {
      const library = createLibrary(() => records);
      await library.getState().ready;
      return library;
    };
    return { kept, records, open };
  };
  const names = (library: Awaited<ReturnType<ReturnType<typeof device>["open"]>>) =>
    library.getState().own.map((p) => p.name);

  beforeEach(() => localStorage.clear());

  it("finds free names", () => {
    expect(freeName(["A", "A 2"], "A")).toBe("A 3");
    expect(freeName([], "A")).toBe("A");
  });

  it("ignores damaged storage", async () => {
    localStorage.setItem("rune.presets", "{not json");
    localStorage.setItem("rune.preset-favourites", '{"a":1}');
    const { kept, open } = device();
    kept.set("presets_x", { name: 3 }).set("preset-favourites_list", { a: 1 });
    const state = (await open()).getState();
    expect(state.own).toEqual([]);
    expect(state.favourites).toEqual([]);
    localStorage.setItem("rune.presets", '[null,{"name":3},"x"]');
    expect(names(await open())).toEqual([]);
  });

  it("keeps, renames, stars and removes across a restart", async () => {
    const { open } = device();
    const library = await open();
    const { add, rename, remove, toggleFavourite } = library.getState();
    expect(await Promise.all([add(preset), add(preset)])).toEqual([null, null]);
    expect(names(await open())).toEqual(["Mine", "Mine 2"]);
    await toggleFavourite("own:Mine");
    expect(await rename("Mine", "Mine 2")).toBe("That name is in use.");
    expect(await rename("Mine", "Warm")).toBeNull();
    expect((await open()).getState().favourites).toEqual(["own:Warm"]);
    await remove("Warm");
    const reloaded = await open();
    expect(names(reloaded)).toEqual(["Mine 2"]);
    expect(reloaded.getState().favourites).toEqual([]);
  });

  it("brings over what older versions kept, once, and forgets it only when it is safe", async () => {
    const old = () => {
      localStorage.setItem("rune.presets", JSON.stringify([preset, { ...preset, name: "Cold" }]));
      localStorage.setItem("rune.preset-favourites", '["own:Cold"]');
    };
    old();
    const { records, open } = device();
    const put = records.put;
    records.put = async () => {
      throw new Error("no room");
    };
    expect(names(await open())).toEqual(["Cold", "Mine"]);
    expect(localStorage.getItem("rune.presets")).not.toBeNull();
    records.put = put;
    expect(names(await open())).toEqual(["Cold", "Mine"]);
    expect(localStorage.getItem("rune.presets")).toBeNull();
    expect(localStorage.getItem("rune.preset-favourites")).toBeNull();
    // The same list again, as after going back to an older version for a while.
    old();
    const again = await open();
    expect(names(again)).toEqual(["Cold", "Mine"]);
    expect(again.getState().favourites).toEqual(["own:Cold"]);
  });

  it("says so when the device cannot keep one", async () => {
    const { records, open } = device();
    const library = await open();
    records.put = async () => {
      throw new Error("no room");
    };
    expect(await library.getState().add(preset)).toBe("This device could not keep it.");
    expect(names(library)).toEqual([]);
  });
});
