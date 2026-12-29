/** https://openaccess-api.clevelandart.org: works dedicated to the public (CC0) with a picture. */
import { list, record, text } from "./json.ts";
import { type Ask, allowed, getJson, LIMITS } from "./net.ts";
import type { Result } from "./types.ts";

const API = "https://openaccess-api.clevelandart.org/api/artworks/";

export async function searchCleveland(query: string, ask: Ask): Promise<Result[]> {
  const params = new URLSearchParams({
    q: query,
    cc0: "1",
    has_image: "1",
    limit: "24",
    fields: "id,title,share_license_status,url,images,creators",
  });
  const answer = record(await getJson("cleveland", `${API}?${params}`, ask));
  return list(answer.data).flatMap((value): Result[] => {
    const work = record(value);
    const images = record(work.images);
    const page = text(work.url, 2000);
    const preview = text(record(images.web).url, 2000);
    if (work.share_license_status !== "CC0" || !page || !preview) return [];
    if (!allowed("cleveland", preview)) return [];
    // The print copy, unless it is enormous; the archive's own is a TIFF.
    const print = record(images.print);
    const big = Number(print.filesize) < LIMITS.picture ? print : record(images.web);
    const [width, height] = [Number(big.width), Number(big.height)];
    const author = text(record(list(work.creators)[0]).description);
    return [
      {
        source: "cleveland",
        id: String(work.id),
        kind: "picture",
        name: text(work.title, 120) ?? "Untitled",
        ...(author && { author }),
        licence: { name: "CC0 1.0", use: "free" },
        page,
        preview,
        file: text(big.url, 2000) ?? preview,
        ...(width > 0 && height > 0 && { size: { width, height } }),
      },
    ];
  });
}
