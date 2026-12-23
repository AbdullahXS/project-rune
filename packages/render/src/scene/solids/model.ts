import type { ModelAsset } from "@rune/document";
import {
  Box3,
  type BufferGeometry,
  LoadingManager,
  type Material,
  Matrix4,
  type Mesh,
  Texture,
  Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { checkGlb, MODEL_LIMITS, ModelError } from "./glb.ts";

export { ModelError } from "./glb.ts";

export interface ModelPart {
  /** Name of its material: what people call "cap" or "label" on a product. */
  name: string;
  geometry: BufferGeometry;
  material: Material;
  textures: Texture[];
  /** Into a box around 0 whose longest side is 1. */
  matrix: number[];
}
export interface Model {
  parts: ModelPart[];
  stats: ModelAsset["stats"];
  warnings: string[];
}

/** Opens a model from outside. Throws a `ModelError` with a sentence for people. */
export async function openModel(bytes: Uint8Array): Promise<Model> {
  try {
    return await read(bytes);
  } catch (error) {
    if (error instanceof ModelError) throw error;
    throw new ModelError("The model is damaged and could not be opened.");
  }
}

/** WebAssembly, so loaded only for files that need it: not every host allows it. */
async function meshopt() {
  try {
    const { MeshoptDecoder } = await import("three/examples/jsm/libs/meshopt_decoder.module.js");
    await MeshoptDecoder.ready;
    return MeshoptDecoder;
  } catch {
    throw new ModelError(
      "Models with meshopt compression cannot be opened here. Export it without.",
    );
  }
}

async function read(bytes: Uint8Array): Promise<Model> {
  const checked = checkGlb(bytes);
  // The checked file names no addresses; this makes sure that nothing is ever fetched.
  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    if (url.startsWith("blob:")) return url;
    throw new ModelError("The model points to other files.");
  });
  const loader = new GLTFLoader(manager);
  if (checked.meshopt) loader.setMeshoptDecoder(await meshopt());
  const { scene } = await loader.parseAsync(checked.bytes.buffer, "");
  scene.updateMatrixWorld(true);
  const box = new Box3().setFromObject(scene, true);
  const size = box.getSize(new Vector3());
  const longest = Math.max(size.x, size.y, size.z);
  if (!(longest > 0) || !Number.isFinite(longest)) throw new ModelError("The model is empty.");
  const middle = box.getCenter(new Vector3());
  const fit = new Matrix4()
    .makeScale(1 / longest, 1 / longest, 1 / longest)
    .multiply(new Matrix4().makeTranslation(-middle.x, -middle.y, -middle.z));
  const parts: ModelPart[] = [];
  const names = new Map<Material, string>();
  scene.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const { geometry, material } = mesh;
    if (!names.has(material)) {
      names.set(material, (material.name || `Part ${names.size + 1}`).slice(0, 200));
    }
    if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const textures = Object.values(material).filter((v): v is Texture => v instanceof Texture);
    const matrix = new Matrix4().multiplyMatrices(fit, mesh.matrixWorld).toArray();
    parts.push({ name: names.get(material) as string, geometry, material, textures, matrix });
  });
  if (!parts.length) throw new ModelError("The model has no surfaces.");
  return {
    parts,
    warnings: checked.warnings,
    stats: {
      triangles: checked.triangles,
      parts: [...new Set(parts.map((p) => p.name))].slice(0, MODEL_LIMITS.parts),
      size: [size.x, size.y, size.z],
    },
  };
}

export function disposeModel(model: Model) {
  for (const { geometry, material, textures } of model.parts) {
    geometry.dispose();
    material.dispose();
    for (const texture of textures) {
      texture.dispose();
      (texture.image as { close?(): void } | null)?.close?.();
    }
  }
}
