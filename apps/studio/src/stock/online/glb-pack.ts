/** A .gltf with its buffers and pictures made into one .glb. The importer checks the result. */
import { sniffImage } from "../../features/assets/sniff.ts";
import { type Json, list, record } from "./json.ts";
import { OnlineError } from "./net.ts";

const bad = () => new OnlineError("The model could not be put together.", "type");
const padded = (n: number) => n + ((4 - (n % 4)) % 4);

export function packGlb(
  gltf: Uint8Array,
  files: ReadonlyMap<string, Uint8Array>,
): Uint8Array<ArrayBuffer> {
  let json: Json;
  try {
    json = record(JSON.parse(new TextDecoder().decode(gltf)));
  } catch {
    throw bad();
  }
  const named = (uri: unknown) => {
    if (typeof uri !== "string") throw bad();
    const file = files.get(uri) ?? files.get(safeDecode(uri));
    if (!file) throw bad();
    return file;
  };
  const chunks: Uint8Array[] = [];
  let length = 0;
  const append = (bytes: Uint8Array) => {
    const at = length;
    chunks.push(bytes);
    length += padded(bytes.byteLength);
    return at;
  };
  const bases = list(json.buffers).map((buffer) => append(named(record(buffer).uri)));
  const views = list(json.bufferViews).map((value) => {
    const view = record(value);
    const base = bases[Number(view.buffer)];
    if (base === undefined) throw bad();
    return { ...view, buffer: 0, byteOffset: base + Number(view.byteOffset ?? 0) };
  });
  const images = list(json.images).map((value) => {
    const { uri, ...image } = record(value);
    if (uri === undefined) return image;
    const bytes = named(uri);
    const mimeType = sniffImage(bytes);
    if (!mimeType) throw bad();
    views.push({ buffer: 0, byteOffset: append(bytes), byteLength: bytes.byteLength } as never);
    return { ...image, mimeType, bufferView: views.length - 1 };
  });
  json.buffers = [{ byteLength: length }];
  json.bufferViews = views;
  if (images.length) json.images = images;

  const head = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = padded(head.length);
  const out = new Uint8Array(28 + jsonLength + length);
  const view = new DataView(out.buffer);
  const word = (at: number, value: number) => view.setUint32(at, value, true);
  word(0, 0x46546c67);
  word(4, 2);
  word(8, out.length);
  word(12, jsonLength);
  word(16, 0x4e4f534a);
  out.fill(0x20, 20, 20 + jsonLength);
  out.set(head, 20);
  word(20 + jsonLength, length);
  word(24 + jsonLength, 0x004e4942);
  let at = 28 + jsonLength;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += padded(chunk.byteLength);
  }
  return out;
}

function safeDecode(uri: string): string {
  try {
    return decodeURIComponent(uri);
  } catch {
    return uri;
  }
}
