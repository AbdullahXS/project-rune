/** Opens a 3D file once, away from the page: a damaged or hostile one cannot freeze the editor. */
import type { EnvironmentAsset, ModelAsset } from "@rune/document";
import {
  disposeModel,
  LightFileError,
  ModelError,
  openModel,
  readLight,
} from "@rune/render/scene-files";

export type SceneFileResult =
  | { ok: true; kind: "model"; stats: ModelAsset["stats"]; warnings: string[] }
  | { ok: true; kind: "environment"; mime: EnvironmentAsset["storage"]["mime"] }
  | { ok: false; message: string };

async function open(file: File): Promise<SceneFileResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    if (String.fromCharCode(...bytes.subarray(0, 4)) !== "glTF") {
      return { ok: true, kind: "environment", mime: readLight(bytes).mime };
    }
    const model = await openModel(bytes);
    disposeModel(model);
    return { ok: true, kind: "model", stats: model.stats, warnings: model.warnings };
  } catch (error) {
    if (error instanceof ModelError || error instanceof LightFileError) {
      return { ok: false, message: error.message };
    }
    throw error;
  }
}

self.onmessage = async (event: MessageEvent<File>) => {
  const result = await open(event.data).catch(
    (): SceneFileResult => ({ ok: false, message: "The file could not be opened." }),
  );
  self.postMessage(result);
};
