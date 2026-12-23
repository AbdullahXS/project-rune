import {
  type Composition,
  type Layer,
  type LayerOf,
  type RuneDocument,
  sourceLayers,
} from "@rune/document";

export interface SourceKey {
  /** Equal keys give equal pictures of the layers a flow comes from, at every moment. */
  key: string;
  /** Every layer those pictures are made of; their fonts and pictures may still be loading. */
  layers: Layer[];
}

const NONE: SourceKey = { key: "", layers: [] };

/** What, besides its own settings, decides how a flow runs. */
export function fluidSourceKey(
  doc: RuneDocument,
  comp: Composition,
  layer: LayerOf<"fluid">,
): SourceKey {
  const used = sourceLayers(layer).filter(
    (s) => !(s as { off?: boolean }).off && comp.layers[s.layerId],
  );
  if (!used.length) return NONE;
  const layers: Layer[] = [];
  const seen = new Set<string>();
  const comps: Record<string, unknown> = {};
  const scenes: Record<string, unknown> = {};

  const add = (from: Composition, id: string | undefined) => {
    const found = id === undefined ? undefined : from.layers[id];
    if (!found || seen.has(`${from.id}/${found.id}`)) return;
    seen.add(`${from.id}/${found.id}`);
    layers.push(found);
    add(from, found.parentId);
    add(from, found.matte?.layerId);
    for (const s of sourceLayers(found)) add(from, s.layerId);
    if (found.type === "scene") {
      scenes[found.props.sceneId] = doc.scenes?.[found.props.sceneId];
    }
    if (found.type !== "comp") return;
    const inner = doc.compositions?.[found.props.compId];
    if (!inner || comps[inner.id]) return;
    comps[inner.id] = inner;
    for (const each of Object.keys(inner.layers)) add(inner, each);
  };
  for (const s of used) add(comp, s.layerId);

  // The sources are placed as seen from the flow, so its own movement counts.
  const own: unknown[] = [layer.transform];
  const above = new Set([layer.id]);
  for (let id = layer.parentId; id && !above.has(id); id = comp.layers[id]?.parentId) {
    above.add(id);
    own.push(comp.layers[id]?.transform);
  }

  const assets: Record<string, unknown> = {};
  const visit = (value: unknown) => {
    if (typeof value === "string") {
      if (Object.hasOwn(doc.assets, value)) assets[value] = doc.assets[value];
    } else if (typeof value === "object" && value !== null) {
      for (const item of Object.values(value)) visit(item);
    }
  };
  visit([layers, scenes]);

  const key = JSON.stringify([
    comp.fps,
    own,
    layers,
    comps,
    scenes,
    doc.dna.color,
    doc.dna.font,
    assets,
  ]);
  return { key, layers };
}
