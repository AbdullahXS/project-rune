/** https://iconify.design/docs/api: the licence is that of the icon's set. */
import { list, record, text } from "./json.ts";
import { licenceOf } from "./licence.ts";
import { type Ask, getJson } from "./net.ts";
import type { Result } from "./types.ts";

const API = "https://api.iconify.design";

export async function searchIconify(query: string, ask: Ask): Promise<Result[]> {
  const params = new URLSearchParams({ query, limit: "32" });
  const answer = record(await getJson("iconify", `${API}/search?${params}`, ask));
  const sets = record(answer.collections);
  return list(answer.icons).flatMap((icon): Result[] => {
    const [, prefix, name] = /^([a-z0-9-]+):([a-z0-9-]+)$/.exec(String(icon)) ?? [];
    if (!prefix || !name) return [];
    const set = record(sets[prefix]);
    const given = record(set.license);
    const licence = licenceOf(text(given.spdx), text(given.title));
    if (!licence) return [];
    const author = text(record(set.author).name);
    return [
      {
        source: "iconify",
        id: `${prefix}:${name}`,
        kind: "icon",
        name: `${name} (${text(set.name, 60) ?? prefix})`,
        ...(author && { author }),
        licence,
        page: `https://icon-sets.iconify.design/${prefix}/${name}/`,
        preview: `${API}/${prefix}/${name}.svg`,
        mono: set.palette !== true,
      },
    ];
  });
}
