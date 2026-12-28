// @vitest-environment node
import { createDocument } from "@rune/document";
import { afterEach, describe, expect, it, vi } from "vitest";
import rust from "../../../../desktop/src-tauri/src/downloads.rs?raw";
import list from "../../../public/packs/list.json" with { type: "json" };
import { writeZip, type ZipInput } from "../../features/zip.ts";
import { sha256Hex } from "../../platform/hash.ts";
import { createEditorStore } from "../../store/editor-store.ts";
import { creditsText } from "../online/credits.ts";
import { checkItem, openPack, PackError, verifyPack } from "./archive.ts";
import { CatalogueSchema, loadCatalogue, PACK_RELEASES } from "./catalogue.ts";
import type { InstalledPack } from "./library.ts";
import { PACK_LIMITS, type PackItem } from "./manifest.ts";
import { assetOf } from "./take.ts";

const text = (s: string) => new TextEncoder().encode(s);
const png = (side: number, tail = 0) => {
  const b = new Uint8Array(40);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(b.buffer);
  view.setUint32(16, side);
  view.setUint32(20, side);
  b[39] = tail;
  return b;
};
const svg = text(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 0h9v9z"/></svg>',
);
const font = new Uint8Array([0, 1, 0, 0, 5, 5]);

type Draft = Omit<PackItem, "file" | "preview" | "licenceText">;
const item = (change: Partial<Draft> = {}): Draft => ({
  id: "a-photo",
  kind: "picture",
  name: "A photo",
  tags: ["sea"],
  author: "Ada",
  licence: "CC0-1.0",
  source: "https://commons.wikimedia.org/wiki/File:A.jpg",
  retrieved: "2026-12-24",
  ...change,
});

interface Parts {
  manifest: Record<string, unknown> & { items: Record<string, unknown>[] };
  files: ZipInput[];
}

async function pack(
  contents: [Draft, Uint8Array, { preview?: Uint8Array; licenceText?: Uint8Array }?][],
  /** Spoils it before it is written. */
  change: (parts: Parts) => void = () => {},
): Promise<Blob> {
  const files = new Map<string, Uint8Array>();
  const ref = async (data: Uint8Array) => {
    const sha256 = await sha256Hex(data);
    files.set(sha256, data);
    return { sha256, bytes: data.length };
  };
  const items: Record<string, unknown>[] = [];
  for (const [draft, data, more = {}] of contents) {
    const one: Record<string, unknown> = { ...draft, file: await ref(data) };
    for (const [key, extra] of Object.entries(more)) one[key] = await ref(extra);
    items.push(one);
  }
  const parts: Parts = {
    manifest: {
      format: 1,
      id: "test",
      version: "1.0.0",
      name: "Test",
      bytes: [...files.values()].reduce((n, f) => n + f.length, 0),
      items,
    },
    files: [...files].map(([sha256, data]) => ({ name: `files/${sha256}`, data })),
  };
  change(parts);
  return writeZip([
    { name: "manifest.json", data: text(JSON.stringify(parts.manifest)) },
    ...parts.files,
  ]);
}

const whole = async (file: Blob) => verifyPack(await openPack(file));

describe("a pack", () => {
  it("opens, and every file is checked", async () => {
    const file = await pack([
      [item(), png(8), { preview: png(4) }],
      [item({ id: "b", kind: "illustration" }), svg, { preview: svg }],
      [
        item({ id: "c", kind: "font", licence: "OFL-1.1" }),
        font,
        { licenceText: text("SIL OPEN FONT LICENSE") },
      ],
    ]);
    const seen: number[] = [];
    await verifyPack(await openPack(file), { onProgress: (share) => seen.push(share) });
    expect(seen.at(-1)).toBe(1);
  });

  const bad: [string, (parts: Parts) => void][] = [
    [
      "a path out of its folder",
      ({ files }) => {
        files[0]!.name = "../../evil.exe";
      },
    ],
    [
      "an absolute path",
      ({ files }) => {
        files[0]!.name = "C:\\evil.exe";
      },
    ],
    ["a file nobody mentions", ({ files }) => void files.push({ name: "files/x", data: png(1) })],
    ["the same name twice", ({ files }) => void files.push(files[0]!)],
    ["a missing file", ({ files }) => void files.pop()],
    [
      "a packed file",
      ({ files }) => {
        files[0]!.compress = true;
      },
    ],
    [
      "changed content",
      ({ files }) => {
        files[0]!.data = png(8, 1);
      },
    ],
    [
      "another size",
      ({ manifest }) => {
        (manifest.items[0]!.file as { bytes: number }).bytes = 41;
      },
    ],
    [
      "a wrong total",
      ({ manifest }) => {
        manifest.bytes = 7;
      },
    ],
    [
      "another format",
      ({ manifest }) => {
        manifest.format = 2;
      },
    ],
    [
      "an unknown field",
      ({ manifest }) => {
        manifest.run = "me";
      },
    ],
    [
      "a licence that asks for more",
      ({ manifest }) => {
        manifest.items[0]!.licence = "CC-BY-4.0";
      },
    ],
    [
      "a script as its source",
      ({ manifest }) => {
        manifest.items[0]!.source = "javascript:alert(1)";
      },
    ],
    [
      "a name with hidden characters",
      ({ manifest }) => {
        manifest.items[0]!.name = "a\u202egpj.exe";
      },
    ],
    ["two items of one id", ({ manifest }) => void manifest.items.push(manifest.items[0]!)],
    [
      "too many items",
      ({ manifest }) => {
        const one = manifest.items[0]!;
        manifest.items = Array.from({ length: PACK_LIMITS.items + 1 }, (_, i) => ({
          ...one,
          id: `i${i}`,
        }));
      },
    ],
  ];
  it.each(bad)("is refused with %s", async (_what, change) => {
    await expect(whole(await pack([[item(), png(8)]], change))).rejects.toBeInstanceOf(PackError);
  });

  it("is refused when it is no archive, cut short, or its entries overlap", async () => {
    const good = await pack([[item(), png(8)]]);
    await expect(openPack(new Blob(["PK"]))).rejects.toBeInstanceOf(PackError);
    await expect(openPack(good.slice(0, good.size - 9))).rejects.toBeInstanceOf(PackError);
    const bytes = new Uint8Array(await good.arrayBuffer());
    const view = new DataView(bytes.buffer);
    // The second entry of the directory points at the first.
    let at = view.getUint32(bytes.length - 6, true);
    at += 46 + view.getUint16(at + 28, true);
    view.setUint32(at + 42, 0, true);
    await expect(openPack(new Blob([bytes]))).rejects.toBeInstanceOf(PackError);
  });

  it("is refused when a file is not what it says", async () => {
    const wrong: [Partial<Draft>, Uint8Array][] = [
      [{ kind: "picture" }, text("<html>")],
      [{ kind: "picture" }, png(30_000)],
      [{ kind: "illustration" }, text('<svg onload="x()"></svg>')],
      [{ kind: "sound" }, png(8)],
      [{ kind: "model" }, text("glTF but not really a model")],
      [{ kind: "light" }, png(8)],
      [{ kind: "font" }, png(8)],
    ];
    for (const [change, data] of wrong) {
      await expect(whole(await pack([[item(change), data]])), change.kind).rejects.toBeInstanceOf(
        PackError,
      );
    }
    // A font under the OFL without the text of the licence.
    const bare = await pack([[item({ kind: "font", licence: "OFL-1.1" }), font]]);
    await expect(openPack(bare)).rejects.toBeInstanceOf(PackError);
    expect(() => checkItem({ kind: "font" }, font)).not.toThrow();
  });

  it("becomes part of the project, with its credit and without the pack", async () => {
    const open = await openPack(await pack([[item({ kind: "illustration" }), svg]]));
    const asset = await assetOf({
      pack: { ...open, sha256: "0".repeat(64), bytes: 1 } satisfies InstalledPack,
      item: open.manifest.items[0]!,
    });
    const store = createEditorStore({
      doc: createDocument({ name: "x" }),
      save: async () => {},
    });
    store.getState().dispatch([{ type: "asset.add", params: { asset } }], { label: "Keep" });
    const { doc } = store.getState();
    expect(doc.assets[asset.id]).toMatchObject({ kind: "vector", name: "A photo" });
    expect(creditsText(doc)).toBe(
      "A photo: by Ada, CC0 1.0, https://commons.wikimedia.org/wiki/File:A.jpg, retrieved 2026-12-24",
    );
    expect(JSON.stringify(doc)).not.toContain(open.manifest.items[0]!.file.sha256);
  });
});

describe("the list of packs", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is sound, and names the address the Windows app downloads from", () => {
    CatalogueSchema.parse(list);
    expect(rust).toContain(`"${PACK_RELEASES}"`);
  });

  it("offers only what is published, from Rune's own releases", async () => {
    const entry = {
      id: "a",
      version: "1.0.0",
      name: "A",
      url: `${PACK_RELEASES}packs/a-1.0.0.runepack`,
      bytes: 5,
      sha256: "a".repeat(64),
      published: true,
      contents: { font: 1 },
      licences: ["OFL-1.1"],
      sources: ["Google Fonts"],
      examples: [{ name: "A" }],
    };
    const serve = (...packs: object[]) =>
      vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ packs })));
    serve(entry, { ...entry, id: "b", published: false });
    expect((await loadCatalogue()).map((p) => p.id)).toEqual(["a"]);
    for (const url of [
      "https://example.com/a.runepack",
      `${PACK_RELEASES}../../x`,
      `${PACK_RELEASES}packs/a?b`,
    ]) {
      serve({ ...entry, url });
      await expect(loadCatalogue(), url).rejects.toThrow();
    }
  });
});
