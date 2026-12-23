import {
  commit,
  createComposition,
  createDocument,
  createLayer,
  type Layer,
  sequentialIds,
} from "@rune/document";

/** A document with one composition of shapes, for tests. */
export function sample(names: string[] = ["Bottom", "Top"]) {
  const ids = sequentialIds();
  const base = createDocument({ name: "T", ids });
  const comp = createComposition({ name: "Comp", duration: 4, fps: 30, ids });
  const layers = names.map((name) => createLayer(comp, "shape", { name, ids }));
  const made = commit(
    base,
    [
      { type: "composition.add", params: { composition: comp } },
      { type: "layer.add", params: { compositionId: comp.id, layers: layers as Layer[] } },
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  return { doc: made.doc, compId: comp.id, ids: layers.map((l) => l.id) };
}
