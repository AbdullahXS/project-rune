/** Recorded answers, cut down, from each source (December 2026). No test touches the network. */
import { createDocument, type RuneDocument } from "@rune/document";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import caddy from "../../../../../infrastructure/Caddyfile?raw";
import tauri from "../../../../desktop/src-tauri/tauri.conf.json?raw";
import { api } from "../../api/client.ts";
import { writeZip } from "../../features/zip.ts";
import { createEditorStore } from "../../store/editor-store.ts";
import { colourMap, searchAmbient } from "./ambientcg.ts";
import { checkPicture, checkSvg } from "./check.ts";
import { searchCleveland } from "./cleveland.ts";
import { mediaFile, searchCommons, searchDrawings, searchFilms, searchSounds } from "./commons.ts";
import { creditsText } from "./credits.ts";
import { fontFile, forgetFonts, searchFonts } from "./fontsource.ts";
import { packGlb } from "./glb-pack.ts";
import { searchIconify } from "./iconify.ts";
import { licenceOf, warningFor } from "./licence.ts";
import { searchMet } from "./met.ts";
import { searchNasa } from "./nasa.ts";
import { allowed, getBytes, getJson } from "./net.ts";
import { forgetPolyHaven, searchScene, searchTextures } from "./polyhaven.ts";
import { searchOnline } from "./search.ts";
import { afterSignIn, hasOnline, SOURCES, setPassedOn, sourcesFor } from "./sources.ts";
import { take } from "./take.ts";
import type { Result } from "./types.ts";

/** Answers by the first key contained in the address; `calls` records what was asked. */
function serve(routes: Record<string, unknown>) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (key === undefined) return new Response("", { status: 404 });
    const body = routes[key];
    if (body instanceof Response) return body;
    return new Response(typeof body === "string" ? body : JSON.stringify(body));
  });
  return calls;
}

beforeEach(() => {
  vi.stubGlobal("location", { hostname: "tauri.localhost" });
  forgetFonts();
  forgetPolyHaven();
  setPassedOn([]);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A server that is signed in to and passes on what `routes` holds; returns what it was asked. */
function passOn(routes: Record<string, unknown>) {
  const asked: { source: string; url: string; kind: string }[] = [];
  setPassedOn(["nasa", "cleveland", "ambientcg", "polyhaven"]);
  vi.spyOn(api, "isSignedIn").mockReturnValue(true);
  vi.spyOn(api.http.client, "POST").mockImplementation((async (
    path: string,
    { body }: { body: (typeof asked)[number] },
  ) => {
    expect(path).toBe("/relay");
    asked.push(body);
    const answer = Object.entries(routes).find(([key]) => body.url.includes(key))?.[1];
    const whole = answer instanceof Uint8Array ? answer : JSON.stringify(answer);
    return { data: new Response(whole as BodyInit).body, response: new Response() };
  }) as never);
  return asked;
}

const commonsPage = (index: number, name: string, licence: string, code: string) => ({
  index,
  title: `File:${name}.jpg`,
  imageinfo: [
    {
      mime: "image/jpeg",
      thumburl: `https://thumb.wikimedia.org/wikipedia/commons/thumb/a/${name}.jpg`,
      descriptionurl: `https://commons.wikimedia.org/wiki/File:${name}.jpg`,
      extmetadata: {
        Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:P">Petar</a>' },
        LicenseShortName: { value: licence },
        License: { value: code },
      },
    },
  ],
});
const commons = {
  query: {
    pages: [
      commonsPage(3, "Unclear", "See page", "see-page"),
      commonsPage(1, "Kifli", "CC BY-SA 4.0", "cc-by-sa-4.0"),
      commonsPage(2, "Trade", "CC BY-NC 2.0", "cc-by-nc-2.0"),
      commonsPage(4, "Fixed", "CC BY-ND 2.0", "cc-by-nd-2.0"),
    ],
  },
};
const metSearch = { total: 2, objectIDs: [1, 2] };
const metWork = (open: boolean) => ({
  isPublicDomain: open,
  title: "Still Life with Bread",
  artistDisplayName: "A. Painter",
  primaryImage: "https://images.metmuseum.org/CRDImages/ep/original/a.jpg",
  primaryImageSmall: "https://images.metmuseum.org/CRDImages/ep/web-large/a.jpg",
});
const iconify = {
  icons: ["mdi:bread", "fun:bread", "trade:bread"],
  collections: {
    mdi: { name: "Material", license: { title: "Apache 2.0", spdx: "Apache-2.0" } },
    fun: { name: "Fun", palette: true, license: { title: "GPL 2.0", spdx: "GPL-2.0-only" } },
    trade: { name: "Trade", license: { title: "CC BY-NC 4.0", spdx: "CC-BY-NC-4.0" } },
  },
};
const fonts = [
  { id: "abel", family: "Abel", category: "sans-serif", license: "OFL-1.1" },
  { id: "abril", family: "Abril Fatface", category: "display", license: "OFL-1.1" },
];
const textures = {
  brick_wall: {
    name: "Brick Wall",
    tags: ["brick"],
    authors: { Rob: "All" },
    download_count: 3,
    thumbnail_url: "https://cdn.polyhaven.com/asset_img/thumbs/brick_wall.png?width=256",
  },
  wood: { name: "Wood", tags: [], authors: {}, download_count: 9 },
};

const jpeg = (width: number, height: number) => {
  const bytes = new Uint8Array(40);
  bytes.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8]);
  new DataView(bytes.buffer).setUint16(7, height);
  new DataView(bytes.buffer).setUint16(9, width);
  return bytes;
};

const ask = {};
const store = () =>
  createEditorStore({
    doc: createDocument({ name: "Test", kind: "website" }),
    save: async () => {},
    mode: "advanced",
  });

const bytesOf = (blob: Blob) =>
  new Promise<Uint8Array>((done) => {
    const reader = new FileReader();
    reader.onload = () => done(new Uint8Array(reader.result as ArrayBuffer));
    reader.readAsArrayBuffer(blob);
  });

describe("licences", () => {
  it("refuses non-commercial and no-derivatives, and never calls the unknown free", () => {
    for (const name of ["CC BY-NC 4.0", "CC-BY-ND-4.0", "Fair use", "noncommercial only"]) {
      expect(licenceOf(name)).toBeNull();
    }
    expect(licenceOf("CC0-1.0")?.use).toBe("free");
    expect(licenceOf("Public domain")?.use).toBe("free");
    expect(licenceOf("CC BY 4.0")?.use).toBe("credit");
    expect(licenceOf("OFL-1.1")?.use).toBe("credit");
    expect(licenceOf("CC BY-SA 3.0")?.use).toBe("share");
    expect(licenceOf("GPL-3.0")?.use).toBe("share");
    expect(licenceOf("Copyrighted")?.use).toBe("unknown");
    expect(licenceOf(undefined)?.use).toBe("unknown");
    expect(warningFor({ name: "x", use: "unknown" })).toContain("not known");
    expect(warningFor({ name: "CC0", use: "free" })).toBeNull();
  });
});

describe("adapters", () => {
  it("Commons: order, author as text, licences filtered, only the words sent", async () => {
    const calls = serve({ "api.php": commons });
    const found = await searchCommons("bread", ask);
    expect(found.map((r) => [r.name, r.licence.use])).toEqual([
      ["Kifli", "share"],
      ["Unclear", "unknown"],
    ]);
    expect(found[0]?.author).toBe("Petar");
    const sent = new URL(calls[0]?.url as string).searchParams;
    expect(sent.get("gsrsearch")).toBe("filetype:bitmap bread");
    expect(calls[0]?.init).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
    expect(calls[0]?.init.headers).toBeUndefined();
  });

  it("Commons: says when the search is busy", async () => {
    serve({ "api.php": { error: { code: "cirrussearch-too-busy-error" } } });
    await expect(searchCommons("bread", ask)).rejects.toThrow("busy");
  });

  it("The Met: public domain works only", async () => {
    serve({ "/search": metSearch, "objects/1": metWork(true), "objects/2": metWork(false) });
    const found = await searchMet("bread", ask);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id: "1", author: "A. Painter", licence: { use: "free" } });
  });

  it("Iconify: the set's licence, with non-commercial sets left out", async () => {
    serve({ "/search": iconify });
    const found = await searchIconify("bread", ask);
    expect(found.map((r) => [r.id, r.licence.use, r.mono])).toEqual([
      ["mdi:bread", "credit", true],
      ["fun:bread", "share", false],
    ]);
  });

  it("Fontsource: searches its own copy of the list, and finds the regular file", async () => {
    const url = "https://cdn.jsdelivr.net/fontsource/fonts/abel@5.3.1/latin-400-normal.woff2";
    const calls = serve({
      "fonts/abel": { variants: { "400": { normal: { latin: { url: { woff2: url } } } } } },
      "v1/fonts": fonts,
    });
    expect((await searchFonts("abel", ask)).map((r) => r.name)).toEqual(["Abel"]);
    await searchFonts("display", ask);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.fontsource.org/v1/fonts");
    expect(await fontFile("abel", ask)).toBe(url);
  });

  it("Poly Haven: filters its own list and names authors", async () => {
    const calls = serve({ "t=textures": textures, "t=hdris": textures, "t=models": {} });
    const found = await searchTextures("brick", ask);
    expect(found).toMatchObject([{ id: "brick_wall", author: "Rob", licence: { use: "free" } }]);
    expect((await searchScene("", ask)).map((r) => r.kind)).toEqual(["light", "light"]);
    expect(calls.every((c) => !c.url.includes("brick"))).toBe(true);
  });

  it("one failing source does not hold back the others", async () => {
    serve({
      "api.php": new Response("", { status: 503 }),
      "/search": metSearch,
      "objects/": metWork(true),
    });
    const got: Record<string, string> = {};
    await searchOnline("pictures", "bread", new AbortController().signal, (source, answer) => {
      got[source.id] =
        answer.state === "done" ? `${answer.results.length}` : JSON.stringify(answer);
    });
    expect(got.met).toBe("2");
    expect(got.commons).toContain("busy");
  });

  it("a cancelled search reports nothing", async () => {
    serve({ "/search": iconify });
    const stop = new AbortController();
    const report = vi.fn();
    const running = searchOnline("icons", "bread", stop.signal, report);
    stop.abort();
    await running;
    expect(report).not.toHaveBeenCalled();
  });
});

describe("downloads", () => {
  it("keeps to the listed hosts, also after a redirect", async () => {
    expect(allowed("met", "https://images2.metmuseum.org/a.jpg")).toBe(true);
    expect(allowed("met", "http://images.metmuseum.org/a.jpg")).toBe(false);
    expect(allowed("met", "https://images.metmuseum.org.evil.example/a.jpg")).toBe(false);
    expect(allowed("fontsource", "https://cdn.jsdelivr.net/npm/x.js")).toBe(false);
    const calls = serve({});
    await expect(getBytes("met", "https://evil.example/a.jpg", 100)).rejects.toThrow("not on");
    expect(calls).toHaveLength(0);
    const moved = new Response("x");
    Object.defineProperty(moved, "url", { value: "https://evil.example/a.jpg" });
    serve({ "a.jpg": moved });
    await expect(getBytes("met", "https://images.metmuseum.org/a.jpg", 100)).rejects.toThrow(
      "not on",
    );
  });

  it("stops at the size cap while the file arrives", async () => {
    let cancelled = false;
    const endless = new ReadableStream({
      pull: (c) => c.enqueue(new Uint8Array(1000)),
      cancel: () => {
        cancelled = true;
      },
    });
    serve({ big: new Response(endless) });
    await expect(getBytes("met", "https://images.metmuseum.org/big", 5000)).rejects.toThrow(
      "too large",
    );
    expect(cancelled).toBe(true);
  });

  it("refuses a false type, too many pixels and a scripted drawing", () => {
    expect(checkPicture(jpeg(800, 600))).toBe("image/jpeg");
    expect(() => checkPicture(new TextEncoder().encode("<html>".repeat(10)))).toThrow("not a PNG");
    expect(() => checkPicture(jpeg(30_000, 30_000))).toThrow("too many pixels");
    const svg = (body: string) =>
      new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`);
    expect(checkSvg(svg('<path d="M0 0h1"/>'))).toContain("<path");
    expect(() => checkSvg(svg("<script>alert(1)</script>"))).toThrow("script");
    expect(() => checkSvg(svg('<path onload="x()" d="M0 0"/>'))).toThrow("script");
    expect(() => checkSvg(new TextEncoder().encode("<html></html>"))).toThrow("not an SVG");
  });

  const icon: Result = {
    source: "iconify",
    id: "mdi:bread",
    kind: "icon",
    name: "bread (Material)",
    author: "Pictogrammers",
    licence: { name: "Apache-2.0", use: "credit" },
    page: "https://icon-sets.iconify.design/mdi/bread/",
    preview: "https://api.iconify.design/mdi/bread.svg",
  };

  it("leaves the project alone when a download is refused", async () => {
    const editor = store();
    const before = editor.getState().doc;
    serve({ "bread.svg": '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>' });
    await expect(take(editor, icon, "keep")).rejects.toThrow("script");
    const picture: Result = { ...icon, source: "met", kind: "picture", id: "1" };
    serve({ "objects/1": metWork(true), "a.jpg": "<html>not a picture</html>".repeat(3) });
    await expect(take(editor, picture, "place")).rejects.toThrow("not a PNG");
    expect(editor.getState().doc).toBe(before);
  });

  it("keeps an icon with its credit, which the credits then list", async () => {
    const editor = store();
    serve({
      "bread.svg":
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M2 2h20v20z"/></svg>',
    });
    await take(editor, icon, "keep");
    const doc: RuneDocument = editor.getState().doc;
    const [asset] = Object.values(doc.assets);
    expect(asset).toMatchObject({
      kind: "vector",
      credit: {
        author: "Pictogrammers (Iconify)",
        license: "Apache-2.0",
        sourceUrl: "https://icon-sets.iconify.design/mdi/bread/",
      },
    });
    expect(creditsText(doc)).toMatch(
      /^bread \(Material\): by Pictogrammers \(Iconify\), Apache-2\.0, https:\S+, retrieved \d{4}-\d\d-\d\d$/,
    );
  });
});

describe("footage, sound and drawings from Commons", () => {
  const file = (title: string, info: object) => ({
    query: {
      pages: [
        {
          index: 1,
          title,
          imageinfo: [
            {
              thumburl: "https://thumb.wikimedia.org/a.jpg",
              descriptionurl: "https://commons.wikimedia.org/wiki/File:A",
              extmetadata: { LicenseShortName: { value: "CC BY 4.0" } },
              ...info,
            },
          ],
        },
      ],
    },
  });

  it("finds each by its own file type, with its length", async () => {
    const calls = serve({
      "filetype%3Avideo": file("File:River.webm", { mime: "video/webm", duration: 28.02 }),
      "filetype%3Aaudio": file("File:Rain.mp3", { mime: "audio/mpeg", duration: 90 }),
      "filetype%3Adrawing": file("File:Loaf.svg", { mime: "image/svg+xml", size: 9000 }),
    });
    expect(await searchFilms("river", ask)).toMatchObject([
      { kind: "film", name: "River", seconds: 28.02, licence: { use: "credit" } },
    ]);
    const [rain] = await searchSounds("rain", ask);
    expect(rain).toMatchObject({ kind: "sound", seconds: 90 });
    // Commons gives an emblem of the file type there, which shows nothing.
    expect(rain?.preview).toBeUndefined();
    expect(await searchDrawings("bread", ask)).toMatchObject([{ kind: "drawing", name: "Loaf" }]);
    expect(calls).toHaveLength(3);
  });

  it("leaves out notes without sound and drawings that are too large", async () => {
    serve({
      "filetype%3Aaudio": file("File:Tune.mid", { mime: "audio/midi" }),
      "filetype%3Adrawing": file("File:Map.svg", { mime: "image/svg+xml", size: 40_000_000 }),
    });
    expect(await searchSounds("tune", ask)).toEqual([]);
    expect(await searchDrawings("map", ask)).toEqual([]);
  });

  const copy = (name: string, type: string, width: number, bandwidth: number) => ({
    src: `https://upload.wikimedia.org/${name}`,
    type,
    width,
    bandwidth,
  });
  const river = (extra: object) => ({
    query: {
      pages: [
        {
          title: "File:River.webm",
          videoinfo: [
            {
              url: "https://upload.wikimedia.org/river.webm",
              mime: "video/webm",
              size: 900_000_000,
              width: 3840,
              duration: 28,
              derivatives: [
                copy("360.mov", 'video/quicktime; codecs="mp4v"', 640, 900_000),
                copy("480.webm", 'video/webm; codecs="vp9, opus"', 854, 1_300_000),
                copy("1080.webm", 'video/webm; codecs="vp9, opus"', 1920, 5_200_000),
              ],
              ...extra,
            },
          ],
        },
      ],
    },
  });

  it("takes the largest copy that is small enough", async () => {
    serve({ "api.php": river({}) });
    const at = (max?: number) => mediaFile("File:River.webm", "film", ask, max);
    expect(await at()).toBe("https://upload.wikimedia.org/1080.webm");
    expect(await at(6_000_000)).toBe("https://upload.wikimedia.org/480.webm");
    await expect(at(1_000_000)).rejects.toThrow("too large");
  });

  it("takes the original when it is no larger than it needs to be", async () => {
    serve({ "api.php": river({ size: 8_000_000, width: 1920 }) });
    expect(await mediaFile("File:River.webm", "film", ask)).toBe(
      "https://upload.wikimedia.org/river.webm",
    );
  });
});

describe("sources through the server", () => {
  const work = {
    id: 7,
    title: "Bread mold",
    share_license_status: "CC0",
    url: "https://clevelandart.org/art/7",
    creators: [{ description: "Unknown baker" }],
    images: {
      web: {
        url: "https://openaccess-cdn.clevelandart.org/7_web.jpg",
        width: "900",
        height: "800",
        filesize: "600000",
      },
      print: {
        url: "https://openaccess-cdn.clevelandart.org/7_print.jpg",
        width: "3400",
        height: "3000",
        filesize: "7600000",
      },
    },
  };
  const moon = (creator: string) => ({
    data: [{ nasa_id: creator, title: "Moon", center: "JPL", secondary_creator: creator }],
    links: [
      { href: "http://images-assets.nasa.gov/image/A/A b~thumb.jpg", rel: "preview", width: 640 },
      { href: "https://images-assets.nasa.gov/image/A/A~large.jpg", width: 1920, height: 1080 },
      { href: "https://images-assets.nasa.gov/image/A/A~orig.tif", width: 9000 },
    ],
  });

  it("are offered only when signed in to a server that has them", async () => {
    vi.stubGlobal("location", { hostname: "studio.example" });
    const names = (kind: "pictures" | "textures") => sourcesFor(kind).map((s) => s.id);
    expect(names("pictures")).toEqual(["commons", "met"]);
    expect(afterSignIn("pictures").map((s) => s.id)).toEqual(["cleveland", "nasa"]);
    await expect(getBytes("nasa", "https://images-api.nasa.gov/x", 10)).rejects.toThrow("offered");
    setPassedOn(["cleveland", "polyhaven"]);
    expect(names("pictures")).toEqual(["commons", "met", "cleveland"]);
    expect(names("textures")).toEqual(["polyhaven"]);
  });

  it("the acceptance test of the specification: bread, from three sources", async () => {
    serve({ "api.php": commons, "/search": metSearch, "objects/": metWork(true) });
    const asked = passOn({ clevelandart: { data: [work] }, "images-api": { collection: {} } });
    const got: Record<string, number> = {};
    await searchOnline("pictures", "bread", new AbortController().signal, (source, answer) => {
      got[source.id] = answer.state === "done" ? answer.results.length : -1;
    });
    expect(got).toEqual({ commons: 2, met: 2, cleveland: 1, nasa: 0 });
    expect(asked.map((a) => [a.source, a.kind])).toEqual([
      ["cleveland", "json"],
      ["nasa", "json"],
    ]);
  });

  it("Cleveland: works given to the public, in the size for print", async () => {
    passOn({ clevelandart: { data: [work, { ...work, share_license_status: "Copyrighted" }] } });
    expect(await searchCleveland("bread", ask)).toMatchObject([
      {
        name: "Bread mold",
        author: "Unknown baker",
        licence: { use: "free" },
        file: "https://openaccess-cdn.clevelandart.org/7_print.jpg",
        size: { width: 3400, height: 3000 },
      },
    ]);
  });

  it("NASA: the largest picture a browser reads, and care with the work of partners", async () => {
    passOn({ "images-api": { collection: { items: [moon("NASA/JPL"), moon("ESA/Hubble")] } } });
    const [own, shared] = await searchNasa("moon", ask);
    expect(own).toMatchObject({
      preview: "https://images-assets.nasa.gov/image/A/A%20b~thumb.jpg",
      file: "https://images-assets.nasa.gov/image/A/A~large.jpg",
      licence: { use: "credit" },
    });
    expect(own?.caution).toContain("logos");
    expect(shared?.licence.use).toBe("unknown");
  });

  it("ambientCG: takes the colour picture out of the material, with its credit", async () => {
    // The browser of the tests cannot read a file; every real one can.
    Blob.prototype.arrayBuffer ??= function (this: Blob) {
      return new Promise((done) => {
        const reader = new FileReader();
        reader.onload = () => done(reader.result as ArrayBuffer);
        reader.readAsArrayBuffer(this);
      });
    };
    const zip = await writeZip([
      { name: "Wood_1K_Color.jpg", data: jpeg(1024, 1024) },
      { name: "Wood_1K_Normal.jpg", data: jpeg(8, 8) },
    ] as never);
    const downloads = [
      { attribute: "1K-JPG", downloadLink: "https://ambientcg.com/get?file=Wood_1K-JPG.zip" },
    ];
    passOn({
      full_json: {
        foundAssets: [
          {
            assetId: "Wood099",
            displayName: "Wood 099",
            previewImage: {},
            downloadFolders: { default: { downloadFiletypeCategories: { zip: { downloads } } } },
          },
        ],
      },
      "get?file": await bytesOf(zip),
    });
    const [wood] = await searchAmbient("wood", ask);
    expect(wood).toMatchObject({ name: "Wood 099", licence: { use: "free" } });
    expect(checkPicture(await colourMap(wood?.file as string, ask))).toBe("image/jpeg");
  });
});

describe("models", () => {
  it("packs a .gltf and its files into one .glb", () => {
    const png = new Uint8Array(32);
    png.set([0x89, 0x50, 0x4e, 0x47]);
    const gltf = {
      asset: { version: "2.0" },
      buffers: [{ uri: "a.bin", byteLength: 6 }],
      bufferViews: [{ buffer: 0, byteOffset: 2, byteLength: 4 }],
      images: [{ uri: "textures/a%20b.png" }],
    };
    const files = new Map([
      ["a.bin", new Uint8Array(6)],
      ["textures/a b.png", png],
    ]);
    const glb = packGlb(new TextEncoder().encode(JSON.stringify(gltf)), files);
    const view = new DataView(glb.buffer);
    expect(view.getUint32(8, true)).toBe(glb.length);
    const json = JSON.parse(
      new TextDecoder().decode(glb.subarray(20, 20 + view.getUint32(12, true))),
    );
    expect(json.buffers).toEqual([{ byteLength: 40 }]);
    expect(json.images).toEqual([{ mimeType: "image/png", bufferView: 1 }]);
    expect(json.bufferViews[1]).toEqual({ buffer: 0, byteOffset: 8, byteLength: 32 });
    expect(() => packGlb(new TextEncoder().encode(JSON.stringify(gltf)), new Map())).toThrow(
      "put together",
    );
  });
});

describe("naming the app", () => {
  it("tells only Poly Haven's API, and only from the Windows app", async () => {
    const calls = serve({ "": {} });
    await getJson("polyhaven", "https://api.polyhaven.com/assets?t=hdris");
    await getBytes("polyhaven", "https://dl.polyhaven.org/a.hdr", 100);
    await getJson("iconify", "https://api.iconify.design/search?query=a");
    expect(calls.map((c) => [c.init.referrer, c.init.referrerPolicy])).toEqual([
      ["/Rune", "unsafe-url"],
      [undefined, "no-referrer"],
      [undefined, "no-referrer"],
    ]);
  });
  it("does not offer or ask Poly Haven on the web, where the address would tell the host", async () => {
    vi.stubGlobal("location", { hostname: "studio.example" });
    const calls = serve({ "": {} });
    expect(hasOnline("textures") || hasOnline("scene")).toBe(false);
    await expect(
      getJson("polyhaven", "https://api.polyhaven.com/assets?t=hdris"),
    ).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});

describe("registry", () => {
  it("has every host in both content policies", () => {
    const studio = caddy
      .split("\n")
      .find((l) => l.includes("Content-Security-Policy") && l.includes("worker-src"));
    // What the server asks for, the page never does.
    const own = SOURCES.filter((s) => s.relay !== "always");
    for (const host of own.flatMap((s) => s.hosts)) {
      expect(studio).toContain(`https://${host}`);
      expect(tauri).toContain(`https://${host}`);
    }
  });

  it("has a source for each kind it claims, each with a date", () => {
    expect(
      ["pictures", "icons", "fonts", "textures", "scene"].every((k) => hasOnline(k as never)),
    ).toBe(true);
    expect(hasOnline("gradients")).toBe(false);
    expect(SOURCES.every((s) => /^\d{4}-\d\d-\d\d$/.test(s.termsRead))).toBe(true);
  });
});
