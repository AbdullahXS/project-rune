/** https://commons.wikimedia.org/w/api.php: licence and author come with every file. */
import { list, record, text } from "./json.ts";
import { licenceOf } from "./licence.ts";
import { type Ask, allowed, getJson, OnlineError } from "./net.ts";
import type { Result } from "./types.ts";

const API = "https://commons.wikimedia.org/w/api.php";

function address(extra: Record<string, string>): string {
  const query = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    origin: "*",
    prop: "imageinfo",
    ...extra,
  });
  return `${API}?${query}`;
}

/** Markup in a field becomes its text; nothing in it is run or loaded. */
const plain = (value: unknown) => {
  const html = text(value, 2000);
  if (!html) return undefined;
  return text(new DOMParser().parseFromString(html, "text/html").body.textContent);
};

async function pages(url: string, ask: Ask) {
  const answer = record(await getJson("commons", url, ask));
  if (answer.error) {
    throw new OnlineError(
      /busy|ratelimit/.test(String(record(answer.error).code))
        ? "The source is busy. Try again later."
        : "The source could not search for that.",
    );
  }
  return list(record(answer.query).pages)
    .map(record)
    .sort((a, b) => Number(a.index) - Number(b.index));
}

export async function searchCommons(query: string, ask: Ask): Promise<Result[]> {
  const found = await pages(
    address({
      generator: "search",
      gsrnamespace: "6",
      gsrsearch: `filetype:bitmap ${query}`,
      gsrlimit: "24",
      iiprop: "url|size|mime|extmetadata",
      // One of Wikimedia's standard thumbnail widths.
      iiurlwidth: "330",
      iiextmetadatafilter: "LicenseShortName|License|LicenseUrl|Artist|Restrictions|NonFree",
    }),
    ask,
  );
  return found.flatMap((page): Result[] => {
    const info = record(list(page.imageinfo)[0]);
    const meta = record(info.extmetadata);
    const value = (key: string) => record(meta[key]).value;
    const title = text(page.title, 300);
    const preview = text(info.thumburl, 2000);
    const url = text(info.descriptionurl, 2000);
    if (!title || !preview || !url || !allowed("commons", url)) return [];
    if (!/^image\/(jpeg|png|webp)$/.test(String(info.mime))) return [];
    if (String(value("NonFree")) === "true") return [];
    const licence = licenceOf(plain(value("LicenseShortName")), plain(value("License")));
    if (!licence) return [];
    const author = plain(value("Artist"));
    const restrictions = plain(value("Restrictions"));
    const [width, height] = [Number(info.width), Number(info.height)];
    return [
      {
        source: "commons",
        id: title,
        kind: "picture",
        name: title
          .replace(/^File:/, "")
          .replace(/\.[^.]+$/, "")
          .slice(0, 120),
        ...(author && { author }),
        licence,
        page: url,
        preview,
        ...(width > 0 && height > 0 && { size: { width, height } }),
        ...(restrictions && { caution: `Also restricted: ${restrictions.replace(/\|/g, ", ")}` }),
      },
    ];
  });
}

/** The address of a copy no wider than 3840, asked for only when the picture is taken. */
export async function commonsFile(title: string, ask: Ask): Promise<string> {
  const [page] = await pages(address({ titles: title, iiprop: "url", iiurlwidth: "3840" }), ask);
  const info = record(list(page?.imageinfo)[0]);
  const url = text(info.thumburl, 2000) ?? text(info.url, 2000);
  if (!url) throw new OnlineError("The picture is no longer there.");
  return url;
}
