/** https://docs.ambientcg.com: materials under CC0. The colour picture is taken out of each. */
import { openZip, ZipError } from "../../features/zip.ts";
import { list, record, text } from "./json.ts";
import { type Ask, allowed, getBytes, getJson, LIMITS, OnlineError } from "./net.ts";
import type { Result } from "./types.ts";

const API = "https://ambientcg.com/api/v2/full_json";

export async function searchAmbient(query: string, ask: Ask): Promise<Result[]> {
  const params = new URLSearchParams({
    q: query,
    type: "Material",
    limit: "24",
    include: "downloadData,imageData,displayData",
  });
  const answer = record(await getJson("ambientcg", `${API}?${params}`, ask));
  return list(answer.foundAssets).flatMap((value): Result[] => {
    const asset = record(value);
    const id = /^\w+$/.exec(String(asset.assetId))?.[0];
    const preview = text(record(asset.previewImage)["256-PNG"], 2000);
    const folder = record(record(asset.downloadFolders).default);
    const archives = list(record(record(folder.downloadFiletypeCategories).zip).downloads);
    const file = ["2K-JPG", "1K-JPG"]
      .map((size) => archives.map(record).find((a) => a.attribute === size))
      .map((archive) => text(archive?.downloadLink, 2000))
      .find((url) => url && allowed("ambientcg", url));
    if (!id || !file) return [];
    return [
      {
        source: "ambientcg",
        id,
        kind: "picture",
        name: text(asset.displayName, 120) ?? id,
        licence: { name: "CC0 1.0", use: "free" },
        page: `https://ambientcg.com/a/${id}`,
        ...(preview && allowed("ambientcg", preview) && { preview }),
        file,
      },
    ];
  });
}

/** The colour of the material; the maps for relief and shine stay behind. */
export async function colourMap(address: string, ask: Ask): Promise<Uint8Array<ArrayBuffer>> {
  const archive = await getBytes("ambientcg", address, LIMITS.model, ask);
  try {
    const zip = await openZip(new Blob([archive]), 60);
    const entry = zip.entries.find((e) => /_Color\.jpg$/i.test(e.name));
    if (!entry) throw new OnlineError("This material has no colour picture.");
    if (entry.size > LIMITS.picture) throw new OnlineError("The picture is too large.", "size");
    return new Uint8Array(await zip.bytes(entry));
  } catch (error) {
    if (error instanceof ZipError) throw new OnlineError("The file is damaged.", "type");
    throw error;
  }
}
