/** One long drag is one step to undo, and keeps no more than its beginning and its end. */
import { expect, it } from "vitest";
import {
  commit,
  createDocument,
  createHistory,
  createId,
  type HistoryState,
  type Operation,
  type RuneDocument,
  record,
  redo,
  undo,
} from "../src/index.ts";

function begin() {
  const doc = createDocument({ name: "Drag", kind: "ui" });
  const parentId = doc.pages[doc.pageOrder[0] as string]?.rootId as string;
  const ids = [createId("n"), createId("n")];
  const frames = ids.map((id) => ({ id, type: "frame", style: { base: { left: 0, top: 0 } } }));
  const node = { type: "section", children: frames };
  const made = commit(
    doc,
    [{ type: "node.insert", params: { parentId, node } }] as unknown as Operation[],
    { actor: "user", ids: createId },
  );
  if (!made.ok) throw new Error(made.error.message);
  return { doc: made.doc, ids };
}

/** Each step is a list of [element, property, value]. */
function drag(steps: [number, string, unknown][][]) {
  const { doc, ids } = begin();
  let now: RuneDocument = doc;
  let history: HistoryState = createHistory();
  steps.forEach((step, at) => {
    const ops = step.map(([n, key, value]) => ({
      type: "node.updateStyle",
      params: {
        ...{ nodeId: ids[n], target: "base" },
        ...(value === null ? { unset: [key] } : { set: { [key]: value } }),
      },
    })) as unknown as Operation[];
    const made = commit(now, ops, { actor: "user" });
    if (!made.ok) throw new Error(made.error.message);
    const { patches, inversePatches } = made;
    const entry = { label: "Move", actor: "user" as const, patches, inversePatches, at };
    history = record(history, { ...entry, coalesceKey: "drag" });
    now = made.doc;
  });
  return { doc, now, history };
}

function goesBackAndForth({ doc, now, history }: ReturnType<typeof drag>) {
  expect(history.past).toHaveLength(1);
  const back = undo(history, now);
  expect(back?.doc).toEqual(doc);
  expect(redo(back?.history as HistoryState, back?.doc as RuneDocument)?.doc).toEqual(now);
}

it("does not grow with the length of a drag", () => {
  const steps = (count: number) =>
    drag(
      Array.from({ length: count }, (_, i) => [
        [0, "left", i + 1],
        [0, "top", i + 2],
        [1, "left", i + 3],
      ]),
    );
  const long = steps(500);
  goesBackAndForth(long);
  const size = ({ history }: typeof long) =>
    (history.past[0]?.patches.length ?? 0) + (history.past[0]?.inversePatches.length ?? 0);
  expect(size(long)).toBe(size(steps(3)));
});

it("gives the same back whatever a drag did in between", () => {
  let seed = 7;
  const random = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const keys = ["left", "top", "width", "opacity"];
  const value = (key: string) =>
    key === "opacity" ? random(10) / 10 : random(4) === 0 && key === "width" ? null : random(90);
  for (let round = 0; round < 60; round++) {
    const steps = Array.from({ length: 1 + random(12) }, () =>
      Array.from({ length: 1 + random(3) }, (): [number, string, unknown] => {
        const key = keys[random(keys.length)] as string;
        return [random(2), key, value(key)];
      }),
    );
    const made = drag(steps);
    // Steps that change nothing are not recorded.
    if (made.history.past.length > 0) goesBackAndForth(made);
  }
});
