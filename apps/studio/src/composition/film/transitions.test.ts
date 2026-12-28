// @vitest-environment jsdom
import { type Composition, commit, type Operation } from "@rune/document";
import { transitionSpans } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { splitLayers } from "../edits.ts";
import { sample } from "../testing.ts";
import { roll } from "./cut.ts";
import { curveOf, curveValue, edgeTransition, setTransition } from "./transitions.ts";

/** Two shapes, two seconds each. */
function pair() {
  const made = sample(["A", "B"]);
  let { doc } = made;
  const [a, b] = made.ids as [string, string];
  const run = (ops: Operation[]) => {
    const r = commit(doc, ops, { actor: "user" });
    if (!r.ok) throw new Error(r.error.message);
    doc = r.doc;
  };
  const now = () => doc.compositions?.[made.compId] as Composition;
  const set = (layerId: string, path: string, value: unknown) =>
    run([
      {
        type: "layer.set",
        params: { compositionId: made.compId, layerId, path, value },
      } as Operation,
    ]);
  set(a, "end", 2);
  set(b, "start", 2);
  const layer = (id: string) => now().layers[id] as NonNullable<Composition["layers"][string]>;
  return { a, b, run, now, layer, doc: () => doc };
}

describe("transitions between clips", () => {
  it("join the clips from either side of the cut, and only one lies there", () => {
    const f = pair();
    f.run(setTransition(f.now(), f.layer(f.a), "end", "dissolve"));
    expect(f.layer(f.b).transitionIn).toEqual({ kind: "dissolve", duration: 1, from: f.a });
    expect(edgeTransition(f.now(), f.layer(f.a), "end")?.owner.id).toBe(f.b);
    f.run(setTransition(f.now(), f.layer(f.b), "start", "wipe"));
    expect(f.layer(f.b).transitionIn).toMatchObject({ kind: "wipe", from: f.a, duration: 1 });
    f.run(setTransition(f.now(), f.layer(f.a), "end", null));
    expect(f.layer(f.b).transitionIn).toBeUndefined();
  });

  it("go into nothing where no clip follows", () => {
    const f = pair();
    f.run(setTransition(f.now(), f.layer(f.b), "end", "dip"));
    expect(f.layer(f.b).transitionOut).toMatchObject({ kind: "dip", color: "#000000" });
  });

  it("stay on the cut when it is rolled and when a clip is split", () => {
    const f = pair();
    f.run(setTransition(f.now(), f.layer(f.a), "end", "push"));
    f.run(roll(f.doc(), f.now(), f.a, "end", 0.5).ops);
    expect(transitionSpans(f.now())[0]).toMatchObject({ start: 2, end: 3 });
    const { ops, ids } = splitLayers(f.now(), [f.a], 1);
    f.run(ops);
    expect(f.layer(f.b).transitionIn?.from).toBe(ids[0]);
    expect(f.layer(ids[0] as string).transitionIn).toBeUndefined();
    expect(transitionSpans(f.now())).toHaveLength(1);
  });

  it("name their curve", () => {
    expect(curveOf({})).toBe("linear");
    expect(curveOf({ ease: curveValue("overshoot") as never })).toBe("overshoot");
    expect(curveOf({ ease: { out: [0.2, 0.1], in: [0.8, 1] } })).toBe("custom");
  });
});
