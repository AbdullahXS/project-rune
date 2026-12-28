/** Opens a 3D file once, away from the page: a damaged or hostile one cannot freeze the editor. */
import type { EnvironmentAsset, MeshAsset, ModelAsset } from "@rune/document";
import { bounds, MeshError, readObj, writeMesh } from "@rune/mesh";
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
  | {
      ok: true;
      kind: "mesh";
      bytes: Uint8Array<ArrayBuffer>;
      stats: MeshAsset["stats"];
      /** Names, in the order the faces count them. */
      materials: string[];
      size: [number, number, number];
      warnings: string[];
    }
  | { ok: false; message: string };

async function open(file: File): Promise<SceneFileResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    if (/\.obj$/i.test(file.name)) {
      const { mesh: found, materials, warnings } = readObj(bytes);
      const { min, max } = bounds(found);
      // Around its own middle, so that it turns and scales in place.
      const mesh = found.withPoints(
        found.points.map((v, i) => v - (min[i % 3]! + max[i % 3]!) / 2),
      );
      return {
        ok: true,
        kind: "mesh",
        bytes: writeMesh(mesh),
        stats: { points: mesh.pointCount, faces: mesh.faceCount },
        materials,
        size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
        warnings,
      };
    }
    if (String.fromCharCode(...bytes.subarray(0, 4)) !== "glTF") {
      return { ok: true, kind: "environment", mime: readLight(bytes).mime };
    }
    const model = await openModel(bytes);
    disposeModel(model);
    return { ok: true, kind: "model", stats: model.stats, warnings: model.warnings };
  } catch (error) {
    if (
      error instanceof ModelError ||
      error instanceof LightFileError ||
      error instanceof MeshError
    ) {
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
