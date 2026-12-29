/** Loads what the scenes of a composition need before they can be drawn. */
import { compositionContents, type RuneDocument } from "@rune/document";
import type { RenderAssets } from "../types.ts";
import type { SceneRenderer } from "./scene-renderer.ts";

/** Returns the names of what is missing on this device. */
export async function prepareScenes(
  doc: RuneDocument,
  compositionId: string,
  host: RenderAssets,
  renderer: SceneRenderer,
  maxSize: number,
): Promise<string[]> {
  const scenes = compositionContents(doc, compositionId).scenes.flatMap(
    (id) => doc.scenes?.[id] ?? [],
  );
  if (!scenes.length) return [];
  const missing = await renderer.maker.prepare(doc, scenes, host);
  await Promise.all(
    scenes.map(async ({ environment: { source } }) => {
      if (source.kind !== "asset") return;
      if (await renderer.environment.load(doc, source.assetId, host, maxSize)) return;
      missing.push(doc.assets[source.assetId]?.name ?? source.assetId);
    }),
  );
  renderer.loads++;
  return missing;
}
