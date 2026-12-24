/** https://metmuseum.github.io: only public domain works with a picture are offered. */
import { gather, list, record, text } from "./json.ts";
import { type Ask, getJson } from "./net.ts";
import type { Result } from "./types.ts";

const API = "https://collectionapi.metmuseum.org/public/collection";

export async function searchMet(query: string, ask: Ask): Promise<Result[]> {
  const params = new URLSearchParams({ q: query, hasImages: "true", limit: "24" });
  const answer = record(await getJson("met", `${API}/v1.1/search?${params}`, ask));
  const ids = list(answer.objectIDs)
    .filter((id): id is number => Number.isInteger(id))
    .slice(0, 24);
  const found = await gather(ids, 4, async (id): Promise<Result | null> => {
    const work = record(await getJson("met", `${API}/v1/objects/${id}`, ask));
    const preview = text(work.primaryImageSmall, 2000);
    if (work.isPublicDomain !== true || !preview) return null;
    const author = text(work.artistDisplayName);
    return {
      source: "met",
      id: String(id),
      kind: "picture",
      name: text(work.title, 120) ?? "Untitled",
      ...(author && { author }),
      licence: { name: "CC0 (public domain)", use: "free" },
      page: `https://www.metmuseum.org/art/collection/search/${id}`,
      preview,
    };
  });
  ask.signal?.throwIfAborted();
  return found;
}

/** The full picture first, then the smaller one for works whose original is enormous. */
export async function metFiles(id: string, ask: Ask): Promise<string[]> {
  const work = record(await getJson("met", `${API}/v1/objects/${encodeURIComponent(id)}`, ask));
  return [text(work.primaryImage, 2000), text(work.primaryImageSmall, 2000)].filter(
    (url): url is string => Boolean(url),
  );
}
