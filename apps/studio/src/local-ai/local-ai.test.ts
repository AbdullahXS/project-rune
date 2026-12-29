import { File as NodeFile } from "node:buffer";
import {
  createDocument,
  type ImageAsset,
  type NodeSpec,
  type Operation,
  sequentialIds,
} from "@rune/document";
import { MODELS, modelById } from "@rune/local-ai";
import { afterEach, expect, it, vi } from "vitest";
import { paste, serialize } from "../editor/clipboard.ts";
import { showOps } from "../editor/picture/develop.ts";
import { createEditorStore } from "../store/editor-store.ts";
import { toSrt, toVtt } from "./cues-file.ts";
import { between } from "./cut.ts";
import {
  createDownloadShelf,
  createStore,
  type Downloads,
  joinShelves,
  linkTo,
  MODEL_RELEASE,
  type Root,
} from "./shelf.ts";

const picture = (id: string, extra: object = {}): ImageAsset => ({
  id,
  kind: "image",
  name: id,
  origin: "upload",
  storage: {
    key: "local/x",
    mime: "image/png",
    bytes: 9,
    width: 4,
    height: 4,
    sha256: "a".repeat(64),
  },
  ...extra,
});
const [SOURCE, MASK, CUT, NODE] = [
  "a_source00001",
  "a_mask0000001",
  "a_cut00000001",
  "n_img0000001",
];

function project() {
  const doc = createDocument({ name: "T", ids: sequentialIds() });
  const store = createEditorStore({ doc, save: async () => {}, now: () => 1 });
  const parentId = doc.pages[doc.pageOrder[0] ?? ""]?.rootId ?? "";
  const run = (ops: unknown[]) => {
    const r = store.getState().dispatch(ops as Operation[], { label: "x" });
    if (!r.ok) throw new Error(JSON.stringify(r));
  };
  const node = {
    type: "section",
    children: [{ id: NODE, type: "image", props: { assetId: CUT } }],
  } as NodeSpec;
  run([
    ...[
      picture(SOURCE),
      picture(MASK),
      picture(CUT, { edit: { source: SOURCE, adjust: { mask: { asset: MASK } } } }),
    ].map((asset) => ({ type: "asset.add", params: { asset } })),
    { type: "node.insert", params: { parentId, node } },
  ]);
  const image = () => {
    const n = store.getState().doc.nodes[NODE];
    if (n?.type !== "image") throw new Error("no picture");
    return n;
  };
  return { store, run, image };
}

afterEach(() => vi.unstubAllGlobals());

it("takes the mask away with the last picture it cuts out, and undo brings both back", () => {
  const { store, run, image } = project();
  const { doc } = store.getState();
  run(showOps(doc, image(), doc.assets[SOURCE] as ImageAsset, {}, null));
  expect(Object.keys(store.getState().doc.assets)).toEqual([SOURCE]);
  store.getState().undo();
  expect(store.getState().doc.assets[CUT]).toEqual(doc.assets[CUT]);
  expect(store.getState().doc.assets[MASK]).toBeTruthy();
});

it("copies a cut-out into another project with its original and its mask", () => {
  const { store } = project();
  const clip = serialize(store.getState().doc, [NODE]);
  expect(clip?.assets.map((a) => a.id)).toEqual([SOURCE, MASK, CUT]);
  const doc = createDocument({ name: "U", ids: sequentialIds() });
  const other = createEditorStore({ doc, save: async () => {}, now: () => 1 });
  const parentId = doc.pages[doc.pageOrder[0] ?? ""]?.rootId ?? "";
  const section = { type: "node.insert", params: { parentId, node: { type: "section" } } };
  other.getState().dispatch([section as Operation], { label: "x" });
  expect(paste(other, clip)).toBe(true);
  const cut = Object.values(other.getState().doc.assets).find((a) => a.kind === "image" && a.edit);
  expect(cut?.kind === "image" && cut.edit?.adjust.mask?.asset).toBe(MASK);
});

function disk(): Root & { files: Map<string, Blob> } {
  const files = new Map<string, Blob>();
  let made = false;
  const folder = {
    async getFileHandle(name: string, options?: { create?: boolean }) {
      if (!files.has(name) && !options?.create) throw new DOMException("", "NotFoundError");
      return {
        getFile: async () => files.get(name),
        createWritable: async () => ({
          write: async (b: ArrayBuffer) => void files.set(name, new Blob([b])),
          close: async () => {},
        }),
      };
    },
    removeEntry: async (name: string) => void files.delete(name),
  };
  return {
    files,
    getDirectoryHandle: (async (_: string, options?: { create?: boolean }) => {
      if (!made && !options?.create) throw new DOMException("", "NotFoundError");
      made = true;
      return folder;
    }) as unknown as Root["getDirectoryHandle"],
  };
}

it("keeps no file that is not a model from the list, whatever its name or size", async () => {
  // The test page's own cannot be read.
  vi.stubGlobal("File", NodeFile);
  const root = disk();
  const store = createStore(async () => root);
  const small = new File(["x"], "modnet.onnx");
  // As long as a real one.
  const long = new File([new Uint8Array(2_243_022)], "silero-vad.onnx");
  expect(await store.add([small, long])).toEqual({
    ready: [],
    unknown: ["modnet.onnx", "silero-vad.onnx"],
  });
  expect(root.files.size).toBe(0);
});

it("writes SRT and VTT that other programs read", () => {
  const cues = [
    { start: 0, end: 1.2345, text: "One\n\ntwo" },
    { start: 3661.5, end: 3662, text: "a < b & c" },
  ];
  expect(toSrt(cues)).toBe(
    "1\n00:00:00,000 --> 00:00:01,235\nOne\ntwo\n\n2\n01:01:01,500 --> 01:01:02,000\na < b & c\n",
  );
  expect(toVtt(cues)).toBe(
    "WEBVTT\n\n00:00:00.000 --> 00:00:01.235\nOne\ntwo\n\n01:01:01.500 --> 01:01:02.000\na &lt; b &amp; c\n",
  );
});

it("fills the way between two places of the brush", () => {
  const dabs = between({ x: 0, y: 0 }, { x: 30, y: 40 }, 80);
  expect(dabs).toHaveLength(5);
  expect(dabs.at(-1)).toEqual({ x: 30, y: 40 });
});

it("downloads through the content packs' store: only what is missing, and counts all of it", async () => {
  const speech = modelById("speech");
  const kept = new Set([speech.files[1]?.sha256 as string]);
  const asked: string[] = [];
  const downloads: Downloads = {
    list: async () => [...kept].map((sha256) => ({ sha256, bytes: 1, whole: true })),
    open: async () => null,
    async fetch(file, watch) {
      asked.push(file.url);
      watch?.onProgress?.(file.bytes);
    },
    keep: async (sha256) => void kept.add(sha256),
    remove: async (sha256) => void kept.delete(sha256),
  };
  const shelf = createDownloadShelf(downloads);
  let bytes = 0;
  const { signal } = new AbortController();
  await shelf.fetch?.(speech, { signal, onProgress: (n) => (bytes = n) });
  expect(asked).toEqual(speech.files.filter((_, i) => i !== 1).map((f) => MODEL_RELEASE + f.name));
  expect(bytes).toBe(speech.files.reduce((n, f) => n + f.bytes, 0));
  expect(await shelf.has(speech)).toBe(true);
  await shelf.remove(speech);
  expect(kept.size).toBe(0);
});

it("keeps what was chosen by hand once Rune can download, and fetches only what is in neither place", async () => {
  const click = modelById("click");
  const people = modelById("people");
  const [encoder, decoder] = click.files;
  const files = new Map<string, number>();
  let listening = 0;
  const place = (kept: Map<string, number>) => ({
    get: async (f: { sha256: string }) =>
      kept.has(f.sha256) ? ({ size: kept.get(f.sha256) } as Blob) : null,
    has: async (m: typeof click) => m.files.every((f) => kept.has(f.sha256)),
    add: async () => ({ ready: [], unknown: ["by hand"] }),
    remove: async (m: typeof click) => {
      for (const f of m.files) kept.delete(f.sha256);
    },
    onChange: () => {
      listening++;
      return () => void listening--;
    },
  });
  const chosen = new Map([[encoder!.sha256, encoder!.bytes]]);
  const fetched: string[] = [];
  const both = joinShelves(
    {
      ...place(files),
      fetch: async (m) => {
        fetched.push(m.id);
        for (const f of m.files) files.set(f.sha256, f.bytes);
      },
    },
    place(chosen),
  );
  expect(await both.has(click)).toBe(false);
  // One half here, the other there.
  files.set(decoder!.sha256, decoder!.bytes);
  expect(await both.has(click)).toBe(true);
  const watch = { signal: new AbortController().signal, onProgress: () => {} };
  await both.fetch?.(click, watch);
  await both.fetch?.(people, watch);
  expect(fetched).toEqual(["people"]);
  expect((await both.add([])).unknown).toEqual(["by hand"]);
  await both.remove(click);
  expect([await both.has(click), chosen.size, await both.has(people)]).toEqual([false, 0, true]);
  const off = both.onChange(() => {});
  expect(listening).toBe(2);
  off();
  expect(listening).toBe(0);
});

it("links each file to Rune's release, or before that to its makers where they have the same file", () => {
  for (const file of MODELS.flatMap((m): readonly (typeof m.files)[number][] => m.files)) {
    expect(linkTo(file, true)).toBe(MODEL_RELEASE + file.name);
    const before = linkTo(file, false);
    if (file.name.startsWith("realesr")) expect(before).toBeNull();
    // A fixed version, so that the content stays what the list says.
    else expect(before).toMatch(/^https:\/\/huggingface\.co\/[\w./-]+\/resolve\/[0-9a-f]{40}\//);
  }
});
