/** https://images.nasa.gov: NASA's own pictures are free of copyright, its emblems are not. */
import { list, record, text } from "./json.ts";
import { type Ask, allowed, getJson, LIMITS } from "./net.ts";
import type { Result } from "./types.ts";

const API = "https://images-api.nasa.gov/search";
/** Partners whose material may keep its owner's rights. */
const PARTNERS = /\b(ESA|ESO|JAXA|ISRO|CSA|DLR|SpaceX|Boeing|Getty|Reuters)\b|©/i;

const files = (item: unknown) =>
  list(record(item).links)
    .map(record)
    .map((link) => ({
      url:
        text(link.href, 2000)
          ?.replace(/^http:/, "https:")
          .replace(/ /g, "%20") ?? "",
      preview: link.rel === "preview",
      width: Number(link.width) || 0,
      height: Number(link.height) || 0,
      bytes: Number(link.size) || 0,
    }))
    .filter((f) => /\.(jpe?g|png|webp)$/i.test(f.url) && allowed("nasa", f.url));

export async function searchNasa(query: string, ask: Ask): Promise<Result[]> {
  const params = new URLSearchParams({ q: query, media_type: "image", page_size: "24" });
  const answer = record(await getJson("nasa", `${API}?${params}`, ask));
  return list(record(answer.collection).items).flatMap((item): Result[] => {
    const about = record(list(record(item).data)[0]);
    const id = text(about.nasa_id, 200);
    const all = files(item);
    const preview = all.find((f) => f.preview) ?? all[0];
    if (!id || !preview) return [];
    const best =
      all
        .filter((f) => f.bytes < LIMITS.picture && f.width <= LIMITS.side)
        .sort((a, b) => b.width - a.width)[0] ?? preview;
    const by = text(about.photographer) ?? text(about.secondary_creator);
    const partner = PARTNERS.test(`${by ?? ""} ${text(about.secondary_creator) ?? ""}`);
    return [
      {
        source: "nasa",
        id,
        kind: "picture",
        name: text(about.title, 120) ?? id,
        author: by ?? `NASA ${text(about.center, 40) ?? ""}`.trim(),
        licence: partner
          ? { name: "Work with a partner of NASA, licence unknown", use: "unknown" }
          : { name: "NASA media guidelines", use: "credit" },
        page: `https://images.nasa.gov/details/${encodeURIComponent(id)}`,
        preview: preview.url,
        file: best.url,
        ...(best.width > 0 &&
          best.height > 0 && { size: { width: best.width, height: best.height } }),
        caution: "No advertising with NASA's logos or with people",
      },
    ];
  });
}
