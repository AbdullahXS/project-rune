/**
 * The first look at a 3D file from outside. Nothing is decoded here: the container and its table of
 * contents are checked, and whatever Rune does not know is taken out before the real reader sees it.
 */

export class ModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelError";
  }
}

/** Fixed limits against files made to do harm, far above what a product model needs. */
export const MODEL_LIMITS = {
  bytes: 500 * 1024 * 1024,
  json: 64 * 1024 * 1024,
  triangles: 10_000_000,
  nodes: 50_000,
  parts: 2000,
  /** Pixels of the longest side of a picture, and of all pictures together. */
  textureSide: 8192,
  texturePixels: 512 * 1024 * 1024,
} as const;

const EXTENSIONS = new Set([
  "KHR_materials_anisotropy",
  "KHR_materials_clearcoat",
  "KHR_materials_emissive_strength",
  "KHR_materials_ior",
  "KHR_materials_iridescence",
  "KHR_materials_sheen",
  "KHR_materials_specular",
  "KHR_materials_transmission",
  "KHR_materials_unlit",
  "KHR_materials_volume",
  "KHR_mesh_quantization",
  "KHR_texture_transform",
  "EXT_meshopt_compression",
  "EXT_texture_webp",
]);
/** Left out of a scene without a word lost about the shape itself. */
const NAMES: Record<string, string> = {
  KHR_draco_mesh_compression: "Draco compression",
  KHR_texture_basisu: "Basis textures",
};

type Json = Record<string, unknown>;
const list = (value: unknown): Json[] =>
  Array.isArray(value) ? value.filter((v): v is Json => typeof v === "object" && v !== null) : [];
const count = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;

const GLB = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

export interface CheckedModel {
  /** A file with only known contents, safe to hand on. */
  bytes: Uint8Array<ArrayBuffer>;
  triangles: number;
  /** Whether the shapes are packed with meshopt. */
  meshopt: boolean;
  /** What was left out, in words. */
  warnings: string[];
}

export function checkGlb(input: Uint8Array): CheckedModel {
  const bad = () => new ModelError("This is not a complete .glb file.");
  if (input.byteLength > MODEL_LIMITS.bytes) throw new ModelError("The model is over 500 MB.");
  if (input.byteLength < 20) throw bad();
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  if (view.getUint32(0, true) !== GLB) throw new ModelError("Only .glb models can be opened.");
  if (view.getUint32(4, true) !== 2) throw new ModelError("Only glTF 2 models can be opened.");
  if (view.getUint32(8, true) > input.byteLength) throw bad();
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== JSON_CHUNK || 20 + jsonLength > input.byteLength) throw bad();
  if (jsonLength > MODEL_LIMITS.json) throw new ModelError("The model has too many parts.");
  let json: Json;
  try {
    json = JSON.parse(new TextDecoder().decode(input.subarray(20, 20 + jsonLength))) as Json;
  } catch {
    throw bad();
  }
  if (typeof json !== "object" || json === null) throw bad();
  const binAt = 20 + jsonLength;
  let bin = new Uint8Array(0);
  if (binAt + 8 <= input.byteLength && view.getUint32(binAt + 4, true) === BIN_CHUNK) {
    const length = view.getUint32(binAt, true);
    if (binAt + 8 + length > input.byteLength) throw bad();
    bin = new Uint8Array(input.subarray(binAt + 8, binAt + 8 + length));
  }

  const warnings: string[] = [];
  for (const name of Array.isArray(json.extensionsRequired) ? json.extensionsRequired : []) {
    if (!EXTENSIONS.has(String(name))) {
      const known = NAMES[String(name)] ?? "a feature Rune does not read";
      throw new ModelError(`The model needs ${known}. Export it without.`);
    }
  }
  const outside = [...list(json.buffers), ...list(json.images)].some((x) => x.uri !== undefined);
  if (outside) throw new ModelError("The model points to other files. Export it as one .glb file.");
  if (
    list(json.nodes).length > MODEL_LIMITS.nodes ||
    list(json.materials).length > MODEL_LIMITS.parts
  ) {
    throw new ModelError("The model has too many parts.");
  }
  const views = list(json.bufferViews);
  for (const v of views) {
    if (count(v.byteOffset) + count(v.byteLength) > bin.byteLength && !meshopt(v)) throw bad();
  }
  checkTree(json);

  let triangles = 0;
  let drawn = 0;
  const accessors = list(json.accessors);
  const meshes = list(json.meshes).map((mesh) =>
    list(mesh.primitives).reduce((sum, p) => {
      const mode = p.mode === undefined ? 4 : count(p.mode);
      const attributes = (p.attributes ?? {}) as Json;
      const from = p.indices === undefined ? attributes.POSITION : p.indices;
      const items = count(accessors[count(from)]?.count);
      if (mode < 4) return sum;
      return sum + (mode === 4 ? items / 3 : Math.max(0, items - 2));
    }, 0),
  );
  for (const node of list(json.nodes)) {
    if (node.mesh !== undefined) drawn += meshes[count(node.mesh)] ?? 0;
  }
  triangles = Math.round(
    Math.max(
      drawn,
      meshes.reduce((a, b) => a + b, 0),
    ),
  );
  if (triangles > MODEL_LIMITS.triangles) {
    throw new ModelError("The model has over 10 million triangles. Simplify it first.");
  }

  let pixels = 0;
  for (const image of list(json.images)) {
    const v = views[count(image.bufferView)];
    if (!v) throw bad();
    const start = count(v.byteOffset);
    const size = pictureSize(bin.subarray(start, start + count(v.byteLength)));
    if (!size) throw new ModelError("A picture in the model is not PNG, JPEG or WebP.");
    if (Math.max(...size) > MODEL_LIMITS.textureSide) {
      throw new ModelError("A picture in the model is larger than 8192 pixels.");
    }
    pixels += size[0] * size[1];
  }
  if (pixels > MODEL_LIMITS.texturePixels) {
    throw new ModelError("The pictures in the model are too large together.");
  }

  if (list(json.animations).length) warnings.push("Its animation is not used.");
  if (list(json.skins).length)
    warnings.push("Its skeleton is not used; it stands in its base pose.");
  if (list(json.cameras).length) warnings.push("Its cameras are not used.");
  delete json.animations;
  delete json.cameras;
  const unknown = new Set<string>();
  strip(json, unknown);
  if (unknown.has("KHR_lights_punctual")) warnings.push("Its lights are not used.");
  unknown.delete("KHR_lights_punctual");
  if (unknown.size) warnings.push(`Not read: ${[...unknown].sort().join(", ")}.`);
  return { bytes: pack(json, bin), triangles, meshopt: views.some(meshopt), warnings };
}

const meshopt = (v: Json) => Boolean((v.extensions as Json | undefined)?.EXT_meshopt_compression);

/** Every node has one parent and none is inside itself, or the reader would never finish. */
function checkTree(json: Json) {
  const nodes = list(json.nodes);
  const parent = new Map<number, number>();
  nodes.forEach((node, i) => {
    for (const child of Array.isArray(node.children) ? node.children : []) {
      if (parent.has(count(child))) throw new ModelError("The model's parts are nested wrongly.");
      parent.set(count(child), i);
    }
  });
  const fine = new Set<number>();
  for (let i = 0; i < nodes.length; i++) {
    const way = new Set<number>();
    let at: number | undefined = i;
    while (at !== undefined && !fine.has(at)) {
      if (way.has(at)) throw new ModelError("The model's parts are nested wrongly.");
      way.add(at);
      at = parent.get(at);
    }
    for (const id of way) fine.add(id);
  }
}

/** Takes out unknown extensions and everything an exporter may have added for itself. */
function strip(json: Json, unknown: Set<string>) {
  const stack: unknown[] = [json];
  while (stack.length) {
    const at = stack.pop();
    if (Array.isArray(at)) {
      for (const v of at) stack.push(v);
      continue;
    }
    if (typeof at !== "object" || at === null) continue;
    const record = at as Json;
    delete record.extras;
    const extensions = record.extensions as Json | undefined;
    if (typeof extensions === "object" && extensions !== null) {
      for (const name of Object.keys(extensions)) {
        if (EXTENSIONS.has(name)) continue;
        unknown.add(name);
        delete extensions[name];
      }
    }
    for (const v of Object.values(record)) stack.push(v);
  }
  if (Array.isArray(json.extensionsUsed)) {
    json.extensionsUsed = json.extensionsUsed.filter((n) => EXTENSIONS.has(String(n)));
  }
}

function pack(json: Json, bin: Uint8Array): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const pad = (n: number) => (4 - (n % 4)) % 4;
  const jsonLength = text.length + pad(text.length);
  const binLength = bin.length + pad(bin.length);
  const out = new Uint8Array(20 + jsonLength + 8 + binLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, GLB, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.length, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, JSON_CHUNK, true);
  out.fill(0x20, 20, 20 + jsonLength);
  out.set(text, 20);
  view.setUint32(20 + jsonLength, binLength, true);
  view.setUint32(24 + jsonLength, BIN_CHUNK, true);
  out.set(bin, 28 + jsonLength);
  return out;
}

/** Size written in the head of a PNG, JPEG or WebP, without decoding it. */
export function pictureSize(b: Uint8Array): [number, number] | null {
  if (b.length < 30) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (view.getUint32(0) === 0x89504e47) return [view.getUint32(16), view.getUint32(20)];
  if (view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250) {
    const kind = view.getUint32(12);
    if (kind === 0x56503820) {
      return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
    }
    if (kind === 0x5650384c) {
      const bits = view.getUint32(21, true);
      return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
    }
    if (kind === 0x56503858) {
      const three = (at: number) => view.getUint16(at, true) + ((b[at + 2] as number) << 16) + 1;
      return [three(24), three(27)];
    }
    return null;
  }
  if (view.getUint16(0) !== 0xffd8) return null;
  let at = 2;
  while (at + 9 < b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1] as number;
    if (marker === 0xff) {
      at++;
      continue;
    }
    const frame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (frame) return [view.getUint16(at + 7), view.getUint16(at + 5)];
    const alone = marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9);
    at += alone ? 2 : 2 + view.getUint16(at + 2);
  }
  return null;
}
