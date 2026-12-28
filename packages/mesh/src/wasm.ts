/// <reference path="./manifold-file.d.ts" />
import { loadSolids } from "./modifiers/boolean.ts";

/** Loads the solids library in a page or worker, with the address the bundler gave its file. */
export async function loadSolidsInPage(): Promise<void> {
  const { default: file } = await import("manifold-3d/manifold.wasm?url");
  await loadSolids(file);
}
