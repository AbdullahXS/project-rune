import { commit, createDocument, type Operation, sequentialIds } from "@rune/document";
import { unzipSync } from "fflate";
import { beforeEach, describe, expect, it } from "vitest";
import {
  buildExport,
  defaultSettings,
  FORMATS,
  filePath,
  parseRange,
  quickExports,
  siteAddress,
  suitedTo,
  uniquePath,
} from "./formats.ts";
import {
  keepAddress,
  keptAddress,
  loadPresets,
  parsePresets,
  removePreset,
  savePreset,
} from "./presets.ts";
import { outputSize, unionBox } from "./raster.ts";
import { tokenFiles } from "./tokens.ts";

const values = { project: "acme", page: "home", scale: "2", width: "800", height: "600" };

describe("file names", () => {
  it("fills the pattern and keeps folders", () => {
    expect(filePath("{project}/{page}@{scale}x", values, "png")).toBe("acme/home@2x.png");
    expect(filePath("", values, "png")).toBe("acme/home@2x.png");
  });

  it("cannot climb out of the archive or use reserved characters", () => {
    expect(filePath("../../{page}:?", values, "png")).toBe("home--.png");
    expect(filePath("/..//", values, "png")).toBe("export.png");
  });

  it("never overwrites a file of the same name", () => {
    expect(uniquePath("a/b.png", new Set(["a/b.png", "a/b-2.png"]))).toBe("a/b-3.png");
  });
});

describe("output size", () => {
  const source = { width: 1440, height: 900 };
  it("scales, or keeps the aspect ratio for one custom side", () => {
    expect(outputSize(source, { scale: 3 })).toEqual({ width: 4320, height: 2700 });
    expect(outputSize(source, { width: 720 })).toEqual({ width: 720, height: 450 });
    expect(outputSize(source, { height: 90 })).toEqual({ width: 144, height: 90 });
    expect(outputSize(source, { width: 100, height: 100 })).toEqual({ width: 100, height: 100 });
  });

  it("refuses sizes a canvas cannot hold", () => {
    expect(() => outputSize(source, { width: 40_000 })).toThrow(/smaller size/);
  });

  it("joins the boxes of a selection", () => {
    expect(
      unionBox([
        { x: 0, y: 0, width: 10, height: 10 },
        { x: 20, y: 5, width: 10, height: 10 },
      ]),
    ).toEqual({ x: 0, y: 0, width: 30, height: 15 });
    expect(unionBox([])).toBeNull();
  });
});

describe("presets", () => {
  beforeEach(() => localStorage.clear());

  it("saves, replaces by name and removes", () => {
    const settings = {
      format: "png" as const,
      pageIds: ["p_1"],
      scales: [1, 2],
      viewportWidth: 390,
      pattern: "{page}",
      selectionOnly: true,
    };
    savePreset("Social", settings);
    savePreset("Social", { ...settings, scales: [3] });
    expect(loadPresets()).toHaveLength(1);
    expect(loadPresets()[0]?.settings).toMatchObject({ scales: [3], viewportWidth: 390 });
    expect(loadPresets()[0]?.settings).not.toHaveProperty("pageIds");
    expect(removePreset("Social")).toEqual([]);
  });

  it("ignores damaged or unexpected stored data", () => {
    expect(parsePresets("{oops")).toEqual([]);
    expect(parsePresets('{"a":1}')).toEqual([]);
    expect(parsePresets('[null,{"name":"x","settings":{"format":"exe"}}]')).toEqual([]);
    expect(
      parsePresets('[{"name":"x","settings":{"format":"png","scales":[9],"width":-1}}]')[0]
        ?.settings,
    ).toMatchObject({ scales: [1], width: undefined, viewportWidth: 1440 });
  });
});

describe("choices per kind of project", () => {
  const project = (kind: "website" | "ui" | "graphic") => {
    const doc = createDocument({ name: "P" });
    return { ...doc, meta: { ...doc.meta, kind } };
  };

  it("leads with a website for websites and with images of every frame otherwise", () => {
    const site = project("website");
    expect(defaultSettings(site, site.pageOrder[0]!).format).toBe("website");
    expect(suitedTo(site)[0]).toBe("website");
    for (const kind of ["ui", "graphic"] as const) {
      const doc = project(kind);
      expect(defaultSettings(doc, "").format).toBe("png");
      expect(defaultSettings(doc, "").pageIds).toEqual(doc.pageOrder);
      expect(suitedTo(doc)[0]).toBe("png");
      expect(quickExports(doc)[0]?.settings.format).toBe("png");
    }
  });
});

it("offers first what suits the workspace", () => {
  const doc = createDocument({ name: "P", kind: "graphic" });
  const as = (workspace: string) => ({ ...doc, meta: { ...doc.meta, workspace } });
  expect(defaultSettings(as("email"), "").format).toBe("email");
  expect(defaultSettings(as("presentation"), "").format).toBe("pptx");
  expect(suitedTo(as("packaging"))[0]).toBe("print");
  // Every suggestion is a format there is.
  for (const id of ["website", "app", "logo", "print", "document", "photo", "video"]) {
    for (const format of suitedTo(as(id))) expect(FORMATS.map((f) => f.id)).toContain(format);
  }
});

it("reads page ranges and refuses what it cannot", () => {
  expect(parseRange("1-3, 5", 6)).toEqual([0, 1, 2, 4]);
  expect(parseRange("-2", 4)).toEqual([0, 1]);
  expect(parseRange("3-", 4)).toEqual([2, 3]);
  expect(parseRange("2,2", 4)).toEqual([1]);
  for (const bad of ["", "0", "7", "3-1", "a", "1 2", "1,,2"])
    expect(parseRange(bad, 6)).toBeNull();
});

it("keeps only sound choices of a stored preset", () => {
  const [preset] = parsePresets(
    JSON.stringify([
      {
        name: "Press",
        settings: {
          format: "print",
          also: ["png", "exe"],
          background: "url(x)",
          quality: 500,
          print: { bleed: 5, layout: "nup", paper: "a0", inkLimit: 280 },
        },
      },
    ]),
  );
  expect(preset!.settings.also).toEqual(["png"]);
  expect(preset!.settings).not.toHaveProperty("background");
  expect(preset!.settings).not.toHaveProperty("quality");
  expect(preset!.settings.print).toMatchObject({
    bleed: 5,
    layout: "nup",
    paper: "a4",
    inkLimit: 280,
  });
});

it("writes tokens for CSS, SCSS, Tailwind and DTCG that agree", () => {
  const { dna } = createDocument({ name: "T" });
  const files = tokenFiles(dna);
  const [first] = Object.keys(dna.color);
  const value = dna.color[first!]!.value;
  expect(files.get("tailwind.css")).toContain(`--color-${first}: ${value};`);
  expect(files.get("tailwind.css")).toContain("@theme {");
  expect(files.get("tokens.scss")).toMatch(/^\$[\w-]+: .+;$/m);
  expect(files.get("tokens.scss")).not.toContain("var(--");
  const json = JSON.parse(files.get("tokens.json")!) as Record<string, Record<string, unknown>>;
  expect(json.color!.$type).toBe("color");
  expect(json.color![first!]).toMatchObject({
    $value: { colorSpace: "srgb", hex: value.toLowerCase() },
  });
});

it("exports the languages that are chosen, each in its own folder", async () => {
  const doc = createDocument({ name: "Shop", ids: sequentialIds() });
  const pageId = doc.pageOrder[0] as string;
  const op = (type: string, params: object) => ({ type, params }) as unknown as Operation;
  const made = commit(
    doc,
    [
      op("node.insert", {
        parentId: doc.pages[pageId]?.rootId,
        node: {
          type: "section",
          children: [{ type: "text", id: "n_text00001", props: { text: "Bread" } }],
        },
      }),
      op("language.set", { lang: "de" }),
      op("language.translate", { lang: "de", texts: { n_text00001: { words: { text: "Brot" } } } }),
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  const run = (format: "react" | "website" | "tokens", languages: string[] | undefined) =>
    buildExport(
      made.doc,
      { ...defaultSettings(made.doc, pageId), format, languages },
      { selection: [] },
    );
  const folders = (files: string[]) => [...new Set(files.map((f) => f.split("/")[0]))].sort();
  const both = await run("react", ["en", "de", "fr"]);
  expect(folders(both.files)).toEqual(["de", "en"]);
  expect(both.fileName).toBe("shop-react.zip");
  expect(await run("react", ["de"])).toMatchObject({
    files: (await run("react", undefined)).files,
  });
  // A website has all of them in one, and tokens have no words.
  expect((await run("website", ["de"])).files).toEqual(
    expect.arrayContaining(["index.html", "de.html"]),
  );
  expect((await run("tokens", ["en", "de"])).files).toEqual((await run("tokens", undefined)).files);
});

describe("the address of a site", () => {
  beforeEach(() => localStorage.clear());

  it("is read as people write it, and refused when it is none", () => {
    expect(siteAddress("  ")).toBe("");
    expect(siteAddress("shop.example")).toBe("https://shop.example/");
    expect(siteAddress(" http://shop.example/spring ")).toBe("http://shop.example/spring");
    expect(siteAddress("bäcker.example")).toBe("https://xn--bcker-gra.example/");
    for (const wrong of [
      "shop",
      "ftp://shop.example",
      "shop.example/?a=1",
      "shop.example/#a",
      "a b",
    ]) {
      expect(siteAddress(wrong), wrong).toBeNull();
    }
  });

  it("goes into every page and the sitemap, and nothing of it is there without one", async () => {
    const doc = createDocument({ name: "Shop", kind: "website", ids: sequentialIds() });
    const files = async (address?: string) => {
      const settings = { ...defaultSettings(doc, doc.pageOrder[0]!), address };
      const made = await buildExport(doc, settings, { selection: [] });
      // The test browser has no Blob.arrayBuffer.
      const bytes = await new Promise<ArrayBuffer>((done) => {
        const reader = new FileReader();
        reader.onload = () => done(reader.result as ArrayBuffer);
        reader.readAsArrayBuffer(made.blob);
      });
      const zip = unzipSync(new Uint8Array(bytes));
      const text = (name: string) => zip[name] && new TextDecoder().decode(zip[name]);
      return { page: text("index.html"), map: text("sitemap.xml") };
    };
    const at = await files("shop.example/spring");
    expect(at.page).toContain('<link rel="canonical" href="https://shop.example/spring/">');
    expect(at.map).toContain("<loc>https://shop.example/spring/</loc>");
    const without = await files();
    expect(without.page).not.toContain("canonical");
    expect(without.map).toBeUndefined();
  });

  it("is remembered for its own project, and never goes into a saved setting", () => {
    keepAddress("d_one", "shop.example");
    expect(keptAddress("d_one")).toBe("shop.example");
    expect(keptAddress("d_two")).toBeUndefined();
    keepAddress("d_one", "");
    expect(keptAddress("d_one")).toBeUndefined();
    const doc = createDocument({ name: "Shop", kind: "website" });
    const [saved] = savePreset("Site", {
      ...defaultSettings(doc, doc.pageOrder[0]!),
      address: "shop.example",
    });
    expect(saved?.settings).not.toHaveProperty("address");
  });
});
