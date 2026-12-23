/** 3D models and pictures of light: opened in a worker, then stored as they are. */
import { createId, type EnvironmentAsset, type ModelAsset } from "@rune/document";
import { getPlatform } from "../../platform/index.ts";
import { StorageFullError } from "../../platform/types.ts";
import { assetName, type ImportResult } from "./import.ts";
import type { SceneFileResult } from "./scene-file.worker.ts";

export const MODEL_ACCEPT = [".glb", "model/gltf-binary"];
export const LIGHT_ACCEPT = [".hdr", ".exr"];
const MAX_BYTES = 500 * 1024 * 1024;
/** Longer than this and the file is not worth waiting for. */
const PATIENCE = 120_000;

function inspect(file: File): Promise<SceneFileResult> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL("./scene-file.worker.ts", import.meta.url), {
      type: "module",
    });
    const done = (result: SceneFileResult) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(result);
    };
    const timer = setTimeout(
      () => done({ ok: false, message: "The file takes too long to open. Simplify it first." }),
      PATIENCE,
    );
    worker.onmessage = (event: MessageEvent<SceneFileResult>) => done(event.data);
    worker.onerror = () => done({ ok: false, message: "The file could not be opened." });
    worker.postMessage(file);
  });
}

export type SceneImport =
  | { ok: true; asset: ModelAsset | EnvironmentAsset; warnings: string[] }
  | Extract<ImportResult, { ok: false }>;

/** The caller adds the asset, and shows the warnings: what the file had that Rune leaves out. */
export async function importSceneFile(file: File): Promise<SceneImport> {
  const fail = (message: string) => ({ ok: false, message: `${file.name}: ${message}` }) as const;
  if (file.size > MAX_BYTES) return fail("The file is over 500 MB.");
  const found = await inspect(file);
  if (!found.ok) return fail(found.message);
  const mime = found.kind === "model" ? "model/gltf-binary" : found.mime;
  let sha256: string;
  try {
    ({ sha256 } = await getPlatform().blobs.putFile(file, mime));
  } catch (error) {
    if (error instanceof StorageFullError) return fail(error.message);
    throw error;
  }
  const base = { id: createId("a"), name: assetName(file.name), origin: "upload" as const };
  const stored = { key: `local/${sha256}`, sha256, bytes: file.size };
  return found.kind === "model"
    ? {
        ok: true,
        warnings: found.warnings,
        asset: {
          ...base,
          kind: "model",
          storage: { ...stored, mime: "model/gltf-binary" },
          stats: found.stats,
        },
      }
    : {
        ok: true,
        warnings: [],
        asset: { ...base, kind: "environment", storage: { ...stored, mime: found.mime } },
      };
}
