/**
 * Web fonts that were fetched once are kept on the device, so that exports keep the real typeface
 * offline. The cache name is shared with the service worker (`src/offline/sw.js`), which serves the
 * canvas from it.
 */
import { fontSource } from "../../features/fonts.ts";
export const FONT_CACHE = "rune-fonts-v1";

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === "undefined" ? null : await caches.open(FONT_CACHE);
  } catch {
    // Storage can be switched off; fonts then come from the network every time.
    return null;
  }
}

/** Cache first. Only successful responses are kept. */
export async function cachedFetch(url: string, signal?: AbortSignal): Promise<Response> {
  // Only web addresses can be kept; the fonts of the app are on the device anyway.
  const cache = url.startsWith("http") ? await openCache() : null;
  // An opaque copy (stored for a plain `<link>`) cannot be read back, so it does not count.
  const hit = await cache?.match(url, { ignoreVary: true });
  if (hit && hit.type !== "opaque") return hit;
  const response = await fetch(url, { signal: signal ?? null });
  if (response.ok) await cache?.put(url, response.clone()).catch(() => {});
  return response;
}

/** Whether any of the characters falls in a CSS `unicode-range`. */
function covers(range: string, codes: ReadonlySet<number>): boolean {
  return range.split(",").some((part) => {
    const match = /U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/i.exec(part);
    if (!match) return true;
    const from = Number.parseInt(match[1]!.replaceAll("?", "0"), 16);
    const to = Number.parseInt(match[2] ?? match[1]!.replaceAll("?", "f"), 16);
    for (const code of codes) if (code >= from && code <= to) return true;
    return false;
  });
}

export interface WebFonts {
  /** `@font-face` rules whose sources are still the original addresses. */
  css: string;
  files: Map<string, Uint8Array>;
}

/**
 * The stylesheet and font files behind a Google Fonts address, limited to the character subsets
 * that `text` needs. Null when they are neither cached nor reachable.
 */
export async function loadWebFonts(
  href: string,
  text: string,
  signal?: AbortSignal,
): Promise<WebFonts | null> {
  try {
    const sheet = await cachedFetch(fontSource(href), signal);
    if (!sheet.ok) return null;
    // Basic Latin is always kept: text typed later should not change typeface.
    const codes = new Set([32, 65, 97, ...Array.from(text, (c) => c.codePointAt(0)!)]);
    let all = await sheet.text();
    // The app's own stylesheet points on to Google for families and axes it does not bring.
    const imports = /^(?:@import url\("[^"]+"\);)+/.exec(all)?.[0] ?? "";
    for (const [, more] of imports.matchAll(/"([^"]+)"/g)) {
      const rest = await cachedFetch(more!, signal);
      if (!rest.ok) return null;
      all += await rest.text();
    }
    const faces = all.match(/@font-face\s*\{[^}]*\}/g) ?? [];
    const css = faces
      .filter((face) => {
        const range = /unicode-range:\s*([^;}]+)/.exec(face)?.[1];
        return !range || covers(range, codes);
      })
      .join("\n");
    const urls = [
      ...new Set(
        css.match(
          /(?:https?:\/\/(?:fonts\.gstatic\.com|rune-fonts\.localhost)|rune-fonts:\/\/localhost)\/[^)'"\s]+/g,
        ) ?? [],
      ),
    ];
    const files = new Map(
      await Promise.all(
        urls.map(async (url) => {
          const file = await cachedFetch(url, signal);
          if (!file.ok) throw new Error(`Font request failed: ${file.status}`);
          return [url, new Uint8Array(await file.arrayBuffer())] as const;
        }),
      ),
    );
    return { css, files };
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

/**
 * Puts the fonts inside a website export: font files next to it, their rules at the top of the
 * stylesheet, and no request to Google from the published pages.
 */
export function selfHostFonts(files: Map<string, string | Uint8Array>, fonts: WebFonts): void {
  let css = fonts.css;
  let index = 0;
  for (const [url, bytes] of fonts.files) {
    const extension = /\.(woff2|woff|ttf|otf)$/.exec(url)?.[1] ?? "woff2";
    const path = `fonts/font-${++index}.${extension}`;
    files.set(path, bytes);
    css = css.replaceAll(url, path);
  }
  if (typeof files.get("styles.css") !== "string") return;
  // Languages may have a stylesheet of their own.
  for (const [path, styles] of files) {
    if (/^styles(?:-[a-z0-9-]+)?\.css$/.test(path)) files.set(path, `${css}\n${styles}`);
  }
  for (const [path, content] of files) {
    if (!path.endsWith(".html") || typeof content !== "string") continue;
    files.set(
      path,
      content.replace(/<link [^>]*https:\/\/fonts\.(?:googleapis|gstatic)\.com[^>]*>\n?/g, ""),
    );
  }
}
