/** https://commons.wikimedia.org/w/api.php: licence and author come with every file. */
import { list, record, text } from "./json.ts";
import { licenceOf } from "./licence.ts";
import { type Ask, allowed, getJson, LIMITS, OnlineError } from "./net.ts";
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

type Wanted = "bitmap" | "drawing" | "video" | "audio";
const KIND = { bitmap: "picture", drawing: "drawing", video: "film", audio: "sound" } as const;
/** What the app can open. MIDI, for one, holds notes and no sound. */
const TYPES: Record<Wanted, RegExp> = {
  bitmap: /^image\/(jpeg|png|webp)$/,
  drawing: /^image\/svg\+xml$/,
  video: /^video\/|^application\/ogg$/,
  audio: /^audio\/(mpeg|ogg|webm|(x-)?wav|(x-)?flac)$|^application\/ogg$/,
};

const search =
  (wanted: Wanted) =>
  async (query: string, ask: Ask): Promise<Result[]> => {
    const found = await pages(
      address({
        generator: "search",
        gsrnamespace: "6",
        gsrsearch: `filetype:${wanted} ${query}`,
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
      // The picture given for a sound is only the emblem of its file type.
      const preview = wanted === "audio" ? undefined : text(info.thumburl, 2000);
      const url = text(info.descriptionurl, 2000);
      if (!title || !url || !allowed("commons", url)) return [];
      if (!preview && wanted !== "audio") return [];
      if (!TYPES[wanted].test(String(info.mime))) return [];
      if (wanted === "drawing" && Number(info.size) > LIMITS.svg) return [];
      if (String(value("NonFree")) === "true") return [];
      const licence = licenceOf(plain(value("LicenseShortName")), plain(value("License")));
      if (!licence) return [];
      const author = plain(value("Artist"));
      const restrictions = plain(value("Restrictions"));
      const [width = 0, height = 0, seconds = 0] = [info.width, info.height, info.duration].map(
        (n) => Number(n) || 0,
      );
      return [
        {
          source: "commons",
          id: title,
          kind: KIND[wanted],
          name: title
            .replace(/^File:/, "")
            .replace(/\.[^.]+$/, "")
            .slice(0, 120),
          ...(author && { author }),
          licence,
          page: url,
          ...(preview && { preview }),
          ...(width > 0 && height > 0 && { size: { width, height } }),
          ...(seconds > 0 && { seconds }),
          ...(restrictions && { caution: `Also restricted: ${restrictions.replace(/\|/g, ", ")}` }),
        },
      ];
    });
  };

export const searchCommons = search("bitmap");
export const searchDrawings = search("drawing");
export const searchFilms = search("video");
export const searchSounds = search("audio");

/** The drawing itself, not a picture of it. */
export async function drawingFile(title: string, ask: Ask): Promise<string> {
  const [page] = await pages(address({ titles: title, iiprop: "url" }), ask);
  const url = text(record(list(page?.imageinfo)[0]).url, 2000);
  if (!url) throw new OnlineError("The drawing is no longer there.");
  return url;
}

/**
 * The best copy of a film or sound that is not too large to fetch: originals of films are often
 * hundreds of megabytes, and Commons keeps smaller ones beside them.
 */
export async function mediaFile(
  title: string,
  kind: "film" | "sound",
  ask: Ask,
  max: number = LIMITS[kind],
): Promise<string> {
  const [page] = await pages(
    address({ titles: title, prop: "videoinfo", viprop: "url|size|mime|derivatives" }),
    ask,
  );
  const info = record(list(page?.videoinfo)[0]);
  if (!info.url) throw new OnlineError("The file is no longer there.");
  const seconds = Number(info.duration) || 0;
  const playable =
    kind === "film"
      ? /^video\/(webm|mp4)/
      : /^audio\/(mpeg|ogg|webm|(x-)?wav|(x-)?flac)|^application\/ogg/;
  const copies = list(info.derivatives)
    .map(record)
    .map((copy) => ({
      type: String(copy.type),
      url: text(copy.src, 2000),
      bytes: (Number(copy.bandwidth) / 8) * seconds,
      width: Number(copy.width) || 0,
    }));
  const usable = [
    {
      type: String(info.mime),
      url: text(info.url, 2000),
      bytes: Number(info.size) || 0,
      width: Number(info.width) || 0,
    },
    ...copies,
  ].filter(
    (copy) =>
      playable.test(copy.type) &&
      copy.url &&
      allowed("commons", copy.url) &&
      copy.bytes < max * 0.95,
  );
  // More than full HD helps no film made here; among equals the smaller file.
  const wide = (copy: { width: number }) => Math.min(copy.width, 1920);
  const best = usable.sort((a, b) => wide(b) - wide(a) || a.bytes - b.bytes)[0];
  if (!best?.url) throw new OnlineError("The file is too large.", "size");
  return best.url;
}

/** The address of a copy no wider than 3840, asked for only when the picture is taken. */
export async function commonsFile(title: string, ask: Ask): Promise<string> {
  const [page] = await pages(address({ titles: title, iiprop: "url", iiurlwidth: "3840" }), ask);
  const info = record(list(page?.imageinfo)[0]);
  const url = text(info.thumburl, 2000) ?? text(info.url, 2000);
  if (!url) throw new OnlineError("The picture is no longer there.");
  return url;
}
