import {
  type Composition,
  copyLayers,
  createComposition,
  createId,
  type Operation,
} from "@rune/document";
import type { EditorStore } from "../store/editor-store.ts";

export const SIZE_PRESETS = [
  { id: "wide", label: "16:9", width: 1920, height: 1080 },
  { id: "tall", label: "9:16", width: 1080, height: 1920 },
  { id: "square", label: "1:1", width: 1080, height: 1080 },
  { id: "portrait", label: "4:5", width: 1080, height: 1350 },
  { id: "uhd", label: "4K", width: 3840, height: 2160 },
] as const;

export const FRAME_RATES = [24, 25, 30, 50, 60];

export function nextCompositionName(all: Record<string, Composition> | undefined, name: string) {
  const taken = new Set(Object.values(all ?? {}).map((c) => c.name));
  if (!taken.has(name)) return name;
  const base = name.replace(/ \d+$/, "");
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`.slice(0, 120);
}

export function addComposition(
  store: EditorStore,
  settings: Partial<Pick<Composition, "name" | "width" | "height" | "fps" | "duration">>,
): string | null {
  const composition = createComposition(settings);
  const result = store.getState().dispatch([{ type: "composition.add", params: { composition } }], {
    label: "Add composition",
  });
  if (!result.ok) return result.error.message;
  store.getState().openComposition(composition.id);
  return null;
}

/** A copy with its own layers. */
export function duplicateComposition(store: EditorStore, id: string): void {
  const source = store.getState().doc.compositions?.[id];
  if (!source) return;
  const layers = copyLayers(source.layerOrder.flatMap((l) => source.layers[l] ?? []));
  const composition: Composition = {
    ...structuredClone(source),
    id: createId("k"),
    name: nextCompositionName(store.getState().doc.compositions, source.name),
    layers: Object.fromEntries(layers.map((l) => [l.id, l])),
    layerOrder: layers.map((l) => l.id),
  };
  const ops: Operation[] = [{ type: "composition.add", params: { composition } }];
  const result = store.getState().dispatch(ops, { label: "Duplicate composition" });
  if (result.ok) store.getState().openComposition(composition.id);
}

export function removeComposition(store: EditorStore, id: string): string | null {
  const result = store
    .getState()
    .dispatch([{ type: "composition.remove", params: { compositionId: id } }], {
      label: "Delete composition",
    });
  return result.ok ? null : result.error.message;
}

export function renameComposition(store: EditorStore, id: string, name: string): void {
  store
    .getState()
    .dispatch([{ type: "composition.update", params: { compositionId: id, set: { name } } }], {
      label: "Rename composition",
    });
}
