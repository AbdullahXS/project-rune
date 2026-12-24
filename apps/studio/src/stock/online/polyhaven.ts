/**
 * https://github.com/Poly-Haven/Public-API. CC0; its terms ask that the source is named where its
 * results are shown. The list is fetched once per kind and searched here.
 */

import { packGlb } from "./glb-pack.ts";
import { type Json, list, record, text, words } from "./json.ts";
import { type Ask, getBytes, getJson, LIMITS, OnlineError } from "./net.ts";
import type { Result, ResultKind } from "./types.ts";

const API = "https://api.polyhaven.com";
type Type = "hdris" | "textures" | "models";
const lists = new Map<Type, Json>();

export const forgetPolyHaven = () => lists.clear();

async function search(type: Type, kind: ResultKind, query: string, ask: Ask): Promise<Result[]> {
  let all = lists.get(type);
  if (!all) {
    all = record(await getJson("polyhaven", `${API}/assets?t=${type}`, ask));
    lists.set(type, all);
  }
  const wanted = words(query);
  return Object.entries(all)
    .map(([id, value]) => ({ id, asset: record(value) }))
    .filter(({ id, asset }) => {
      const about = [id, asset.name, asset.category, ...list(asset.categories), ...list(asset.tags)]
        .join(" ")
        .toLowerCase();
      return /^[\w-]+$/.test(id) && wanted.every((word) => about.includes(word));
    })
    .sort((a, b) => Number(b.asset.download_count) - Number(a.asset.download_count))
    .slice(0, type === "textures" ? 24 : 12)
    .map(({ id, asset }): Result => {
      const author = text(Object.keys(record(asset.authors)).join(", "));
      const preview = text(asset.thumbnail_url, 2000);
      return {
        source: "polyhaven",
        id,
        kind,
        name: text(asset.name, 120) ?? id,
        ...(author && { author }),
        licence: { name: "CC0 1.0", use: "free" },
        page: `https://polyhaven.com/a/${id}`,
        ...(preview && { preview }),
      };
    });
}

export const searchTextures = (query: string, ask: Ask) =>
  search("textures", "picture", query, ask);

export async function searchScene(query: string, ask: Ask): Promise<Result[]> {
  const [lights, models] = await Promise.all([
    search("hdris", "light", query, ask),
    search("models", "model", query, ask),
  ]);
  return [...lights, ...models];
}

const files = async (id: string, ask: Ask) =>
  record(await getJson("polyhaven", `${API}/files/${encodeURIComponent(id)}`, ask));

function fileUrl(entry: unknown): string {
  const url = text(record(entry).url, 2000);
  if (!url) throw new OnlineError("The file is not offered in this size.");
  return url;
}

/** The colour map at 2K. */
export async function textureFile(id: string, ask: Ask): Promise<string> {
  const all = await files(id, ask);
  return fileUrl(record(record(all.Diffuse ?? all.diffuse ?? all.Color)["2k"]).jpg);
}

/** Light at 2K, which is plenty for lighting a product. */
export async function lightFile(id: string, ask: Ask): Promise<string> {
  return fileUrl(record(record((await files(id, ask)).hdri)["2k"]).hdr);
}

const MODEL_FILES = 40;

/** The 1K model and the files beside it, packed into one .glb. */
export async function modelGlb(id: string, ask: Ask): Promise<Uint8Array<ArrayBuffer>> {
  const entry = record(record(record((await files(id, ask)).gltf)["1k"]).gltf);
  const include = Object.entries(record(entry.include));
  if (include.length > MODEL_FILES) throw new OnlineError("The model has too many files.", "size");
  let left: number = LIMITS.model;
  const fetchFile = async (url: string, max: number) => {
    const bytes = await getBytes("polyhaven", url, Math.min(max, left), ask);
    left -= bytes.byteLength;
    return bytes;
  };
  const gltf = await fetchFile(fileUrl(entry), LIMITS.json);
  const beside = new Map<string, Uint8Array>();
  for (const [name, file] of include) beside.set(name, await fetchFile(fileUrl(file), left));
  return packGlb(gltf, beside);
}
