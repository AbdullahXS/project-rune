import { afterEach, describe, expect, it, vi } from "vitest";
import { loadWebFonts, selfHostFonts } from "./font-cache.ts";

const SHEET = `/* cyrillic */
@font-face { font-family: 'A'; src: url(https://fonts.gstatic.com/s/a/cyr.woff2) format('woff2'); unicode-range: U+0400-045F; }
/* latin */
@font-face { font-family: 'A'; src: url(https://fonts.gstatic.com/s/a/lat.woff2) format('woff2'); unicode-range: U+0000-00FF, U+0131; }`;

const respond = (url: string) =>
  Promise.resolve(new Response(url.includes("googleapis") ? SHEET : new Uint8Array([1, 2, 3])));

describe("web font cache", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps what it fetched and only the subsets the text needs", async () => {
    const stored = new Map<string, Response>();
    vi.stubGlobal("caches", {
      open: async () => ({
        match: async (url: string) => stored.get(url)?.clone(),
        put: async (url: string, response: Response) => void stored.set(url, response),
      }),
    });
    const network = vi.fn(respond);
    vi.stubGlobal("fetch", network);
    const href = "https://fonts.googleapis.com/css2?family=A";
    const online = await loadWebFonts(href, "Hello");
    expect([...(online?.files.keys() ?? [])]).toEqual(["https://fonts.gstatic.com/s/a/lat.woff2"]);
    network.mockImplementation(() => Promise.reject(new TypeError("offline")));
    expect((await loadWebFonts(href, "Hello"))?.files.size).toBe(1);
    expect(await loadWebFonts("https://fonts.googleapis.com/css2?family=B", "")).toBeNull();
    const cyrillic = await loadWebFonts(href, "Привет");
    expect(cyrillic).toBeNull();
  });

  it("moves the fonts into a website export", () => {
    const files = new Map<string, string | Uint8Array>([
      ["styles.css", "body{}"],
      [
        "index.html",
        '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin=""><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=A"><p>Hi</p>',
      ],
    ]);
    selfHostFonts(files, {
      css: "@font-face{src:url(https://fonts.gstatic.com/s/a/lat.woff2)}",
      files: new Map([["https://fonts.gstatic.com/s/a/lat.woff2", new Uint8Array([1])]]),
    });
    expect(files.get("index.html")).toBe("<p>Hi</p>");
    expect(files.get("styles.css")).toBe("@font-face{src:url(fonts/font-1.woff2)}\nbody{}");
    expect(files.has("fonts/font-1.woff2")).toBe(true);
  });
});
