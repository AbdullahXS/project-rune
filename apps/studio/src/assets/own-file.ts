/**
 * One file with a person's own things: templates, presets, brushes and brand kits, together with
 * the pictures and fonts they show. Reading it adds; nothing there is overwritten.
 */
import { strFromU8, strToU8 } from "fflate";
import { validKitDna } from "../editor/dna/kit-file.ts";
import { openZip, writeZip, type ZipInput, type ZipReader } from "../features/zip.ts";
import { sha256File, sha256Hex } from "../platform/hash.ts";
import { type BrandKit, getPlatform, type PlatformAdapter } from "../platform/index.ts";
import { refreshOwn } from "./own-list.ts";

export const OWN_EXTENSION = ".runelib";
const VERSION = 1;
const MAX_LIST = 60 * 1024 * 1024;
const MAX_FILES = 5000;
const MAX_ITEMS = 5000;

/** What such a file can hold, with the old place of each list. */
export const OWN_COLLECTIONS: Record<string, { label: [string, string]; old?: string }> = {
  templates: { label: ["template", "templates"] },
  "own-presets": { label: ["motion preset", "motion presets"], old: "rune.presets" },
  "own-brushes": { label: ["brush", "brushes"], old: "rune.photo.brushes" },
  "own-exports": { label: ["export preset", "export presets"], old: "rune.export-presets" },
  "shared-parts": { label: ["shared part", "shared parts"] },
};

export interface OwnThings {
  collections: Record<string, { key: string; value: unknown }[]>;
  kits: BrandKit[];
}
type Store = Pick<PlatformAdapter, "records" | "blobs" | "kits">;

/** Every stored file named anywhere in a value, with its type. */
export function filesIn(value: unknown, into = new Map<string, string>()): Map<string, string> {
  if (Array.isArray(value)) for (const v of value) filesIn(v, into);
  else if (typeof value === "string") {
    // A clipboard within a template.
    if (value.startsWith('{"kind":"rune-nodes"')) {
      try {
        filesIn(JSON.parse(value), into);
      } catch {
        // Not one after all.
      }
    }
  } else if (typeof value === "object" && value !== null) {
    const { sha256, mime } = value as { sha256?: unknown; mime?: unknown };
    if (typeof sha256 === "string" && /^[0-9a-f]{64}$/.test(sha256)) {
      into.set(sha256, typeof mime === "string" ? mime : "application/octet-stream");
    }
    for (const v of Object.values(value)) filesIn(v, into);
  }
  return into;
}

export async function ownThings(store: Store = getPlatform()): Promise<OwnThings> {
  const collections: OwnThings["collections"] = {};
  for (const [name, { old }] of Object.entries(OWN_COLLECTIONS)) {
    const items = await store.records.list(name);
    // Not opened since the update, so still in the old place.
    let waiting: unknown = null;
    try {
      waiting = old ? JSON.parse(localStorage.getItem(old) ?? "null") : null;
    } catch {
      // Nothing that could be read.
    }
    if (Array.isArray(waiting)) {
      waiting.forEach((value, n) => {
        items.push({ key: `old-${String(n).padStart(4, "0")}`, value });
      });
    }
    if (items.length > 0) collections[name] = items;
  }
  return { collections, kits: await store.kits.list() };
}

export async function packOwn(
  things: OwnThings,
  store: Store = getPlatform(),
): Promise<{ file: Blob; missing: number }> {
  const inputs: ZipInput[] = [
    {
      name: "manifest.json",
      data: strToU8(JSON.stringify({ format: "rune-library", version: VERSION })),
      compress: true,
    },
    { name: "library.json", data: strToU8(JSON.stringify(things)), compress: true },
  ];
  let missing = 0;
  for (const sha of filesIn(things).keys()) {
    const file = await store.blobs.getFile(sha);
    if (file) inputs.push({ name: `assets/${sha}`, data: file });
    else missing++;
  }
  return { file: await writeZip(inputs), missing };
}

export type Added = { ok: true; added: number; text: string } | { ok: false; message: string };
const no = (message: string): Added => ({ ok: false, message });
const NOT_ONE = "This is not a file with your own things.";

export async function readOwn(source: Blob, store: Store = getPlatform()): Promise<Added> {
  let zip: ZipReader;
  let things: OwnThings;
  try {
    zip = await openZip<Blob>(source, MAX_FILES);
    const named = new Map(zip.entries.map((e) => [e.name, e]));
    const [about, list] = [named.get("manifest.json"), named.get("library.json")];
    if (!about || !list || about.size > 65_536) return no(NOT_ONE);
    const manifest = JSON.parse(strFromU8(await zip.bytes(about)));
    if (manifest?.format !== "rune-library") return no(NOT_ONE);
    if (!(manifest.version <= VERSION)) return no("Made with a newer version of Rune.");
    if (list.size > MAX_LIST) return no("The file is too large.");
    things = JSON.parse(strFromU8(await zip.bytes(list)));
  } catch {
    return no(NOT_ONE);
  }
  if (typeof things?.collections !== "object" || !things.collections) return no(NOT_ONE);

  const release = store.blobs.holdForEditor();
  try {
    const types = filesIn(things);
    for (const entry of zip.entries) {
      const sha = /^assets\/([0-9a-f]{64})$/.exec(entry.name)?.[1];
      const mime = sha && types.get(sha);
      if (!sha || !mime || !entry.stored || (await store.blobs.has(sha))) continue;
      const file = await zip.raw(entry);
      if ((await sha256File(file)) !== sha) {
        return no("A picture or font in this file is damaged.");
      }
      await store.blobs.putFile(file, mime, { sha256: sha });
    }
    const added: string[] = [];
    let all = 0;
    const count = (n: number, [one, many]: [string, string]) => {
      all += n;
      if (n > 0) added.push(`${n} ${n === 1 ? one : many}`);
    };
    for (const [name, { label }] of Object.entries(OWN_COLLECTIONS)) {
      const items = things.collections[name];
      if (!Array.isArray(items)) continue;
      const there = new Set(
        await Promise.all((await store.records.list(name)).map((r) => print(r.value))),
      );
      let n = 0;
      for (const item of items.slice(0, MAX_ITEMS)) {
        if (typeof item?.value !== "object" || item.value === null) continue;
        const key = await print(item.value);
        if (there.has(key)) continue;
        there.add(key);
        await store.records.put(name, crypto.randomUUID(), item.value);
        n++;
      }
      count(n, label);
    }
    const kits = await store.kits.list();
    const known = new Set(kits.map((k) => JSON.stringify([k.name, k.dna])));
    let n = 0;
    for (const kit of Array.isArray(things.kits) ? things.kits.slice(0, MAX_ITEMS) : []) {
      const valid = typeof kit?.name === "string" ? validKitDna(kit) : null;
      if (!valid?.ok || known.has(JSON.stringify([kit.name, valid.dna]))) continue;
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      const name = kit.name.slice(0, 80);
      await store.kits.put({ id, name, dna: valid.dna, createdAt: now, updatedAt: now });
      n++;
    }
    count(n, ["brand kit", "brand kits"]);
    await refreshOwn();
    const text = all ? `Added ${added.join(", ")}` : "Everything in it was here already";
    return { ok: true, added: all, text };
  } finally {
    release();
  }
}

/** The same thing gives the same words, however it was stored. */
const print = (value: unknown) => sha256Hex(strToU8(JSON.stringify(value)));
