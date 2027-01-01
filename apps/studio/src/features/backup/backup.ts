/**
 * Everything Rune holds on this device in one `.runebackup` file: projects with their earlier
 * versions, brand kits, settings, records (My assets, presets) and every picture, font, film and sound
 * they use. A zip whose texts are packed one by one, so that no more than one project is in memory at a
 * time.
 *
 * Restoring only ever adds, and says what it added and what stayed. What is on the device stays as it
 * is, and a file that is damaged anywhere is refused before anything of it is stored.
 *
 * Sign-ins, the address of a server and keys for online AI are never in it.
 */
import { createId, loadDocument, type RuneDocument, VisualDNASchema } from "@rune/document";
import { storedWithoutLost } from "../../assets/old-versions.ts";
import { sha256File } from "../../platform/hash.ts";
import type {
  BrandKit,
  PlatformAdapter,
  ProjectSummary,
  VersionInfo,
} from "../../platform/types.ts";
import { referencedHashes } from "../../platform/web-blobs.ts";
import { documentMedia, MAX_DOCUMENT_BYTES } from "../rune-file.ts";
import { openZip, writeZip, type ZipInput, type ZipReader } from "../zip.ts";

export const BACKUP_VERSION = 1;
export const BACKUP_ENDING = ".runebackup";
/** What the directory of a zip may list (zip.ts reads 8 MB of it at most). */
const MAX_ENTRIES = 60_000;
/** No more is unpacked, whatever a file claims, so no more is packed. */
const MAX_LIST_BYTES = 128 * 1024 * 1024;

/**
 * What a person set up for themselves. Not the server, the sign-in, the online AI or anything half
 * done: those belong to one device.
 */
const SETTINGS = [
  "rune.appearance",
  "rune.theme",
  "rune.engine",
  "rune.updates",
  "rune.home.view",
  "rune.panel-view",
  "rune.workspace-view",
  "rune.timeline-height",
  "rune.timeline-height-3d",
  "rune.scopes",
  "rune.guided-step",
  "rune.dismissed",
  "rune.export-presets",
  "rune.presets",
  "rune.preset-favourites",
  "rune.photo.brushes",
  "rune.library.recent",
  "rune.fonts.recent",
  "rune-recent-colours",
] as const;

const readSettings = (): Record<string, string> => {
  const found: Record<string, string> = {};
  for (const key of SETTINGS) {
    const value = localStorage.getItem(key);
    if (value !== null) found[key] = value;
  }
  return found;
};

/** Adds those this device has no choice for yet. Each reader checks what it finds, as always. */
const addSettings = (saved: Record<string, unknown>, count: Counted) => {
  for (const key of SETTINGS) {
    const value = Object.hasOwn(saved, key) ? saved[key] : undefined;
    if (typeof value !== "string") continue;
    if (localStorage.getItem(key) !== null) count.stayed++;
    else {
      localStorage.setItem(key, value);
      count.added++;
    }
  }
};

type SavedVersion = Pick<VersionInfo, "at" | "label" | "reason"> & { entry: string };
interface SavedProject {
  name: string;
  updatedAt: string;
  entry: string;
  /** Oldest first. */
  versions: SavedVersion[];
}
interface Contents {
  format: "rune-backup";
  version: number;
  at: string;
  projects: SavedProject[];
  kits: BrandKit[];
  settings: Record<string, string>;
  /** By collection, then by key. */
  records: Record<string, Record<string, unknown>>;
  /** By SHA-256. `large`: footage and sound, which are never read into memory whole. */
  files: Record<string, { mime: string; large?: true }>;
  /** What could not be read, or was not on the device: in words for the person. */
  missing: string[];
}

export interface Steps {
  /** From 0 to 1. */
  onStep?: (share: number) => void;
  signal?: AbortSignal;
}

/** Nothing when it is larger than `most`: then it could not be unpacked again. */
async function pack(value: unknown, most: number): Promise<Blob | undefined> {
  const text = new Blob([JSON.stringify(value)]);
  if (text.size > most) return undefined;
  return new Response(text.stream().pipeThrough(new CompressionStream("gzip"))).blob();
}

/** Unpacks no more than `most` bytes, whatever the file claims. */
async function unpack(zip: ZipReader, name: string, most: number): Promise<unknown> {
  const entry = zip.entries.find((e) => e.name === name);
  if (!entry?.stored) throw new Error(`${name} is missing`);
  const stream = (await zip.raw(entry)).stream().pipeThrough(new DecompressionStream("gzip"));
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = stream.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    size += next.value.byteLength;
    if (size > most) {
      await reader.cancel();
      throw new Error(`${name} is too large`);
    }
    parts.push(next.value);
  }
  return JSON.parse(await new Blob(parts as BlobPart[]).text()) as unknown;
}

export interface Backup {
  file: Blob;
  name: string;
  projects: number;
  /** What is not in it, because it could not be read or was not on the device. */
  missing: string[];
}

/** A file that is not what its name says would make the whole backup count as damaged. */
async function wholeFile({ blobs }: PlatformAdapter, sha: string): Promise<Blob | undefined> {
  try {
    const file = await blobs.getFile(sha);
    return file && (await sha256File(file)) === sha ? file : undefined;
  } catch {
    return undefined;
  }
}

export async function makeBackup(
  platform: PlatformAdapter,
  { onStep, signal }: Steps = {},
): Promise<Backup> {
  const at = new Date().toISOString();
  const contents: Contents = {
    format: "rune-backup",
    version: BACKUP_VERSION,
    at,
    projects: [],
    kits: [],
    settings: readSettings(),
    records: {},
    files: {},
    missing: [],
  };
  const { missing } = contents;
  /** One thing that cannot be read does not keep the others out. It is named instead. */
  const attempt = async <T>(what: string, read: () => Promise<T>): Promise<T | undefined> => {
    try {
      const found = await read();
      if (found === undefined) missing.push(what);
      return found;
    } catch {
      missing.push(what);
      return undefined;
    }
  };
  contents.kits = (await attempt("Brand kits", () => platform.kits.list())) ?? [];
  for (const name of await platform.records.collections()) {
    // Only of use together with the cloud, which has them.
    if (name === "cloud-bases") continue;
    const list = (await attempt(`Saved: ${name}`, () => platform.records.list(name))) ?? [];
    contents.records[name] = Object.fromEntries(list.map(({ key, value }) => [key, value]));
  }
  const entries: ZipInput[] = [];
  const used = new Set<string>();
  const large = new Set<string>();
  /** Whether it is a whole design. Undefined: it is not in the backup. */
  const keep = async (entry: string, what: string, doc: unknown) => {
    const data = await pack(doc, MAX_DOCUMENT_BYTES);
    if (!data) {
      missing.push(`${what}: too large for a backup`);
      return undefined;
    }
    // Raw text too: a damaged project is kept as it is, and so are its files.
    referencedHashes(doc, used);
    const read = typeof doc === "string" ? null : loadDocument(doc);
    if (read?.ok) for (const sha of documentMedia(read.doc).keys()) large.add(sha);
    entries.push({ name: entry, data });
    return read?.ok === true;
  };

  const release = platform.blobs.holdForEditor();
  try {
    const list = await platform.projects.list();
    for (const [n, summary] of list.entries()) {
      signal?.throwIfAborted();
      onStep?.((n / list.length) * 0.5);
      const { id, name } = summary;
      const doc = await attempt(name, () => platform.projects.get(id));
      if (doc === undefined) continue;
      const saved: SavedProject = {
        name,
        updatedAt: summary.updatedAt,
        entry: `projects/${n}.json.gz`,
        versions: [],
      };
      const whole = await keep(saved.entry, name, doc);
      if (whole === undefined) continue;
      if (!whole) missing.push(`${name}: kept as it is, but damaged`);
      const versions = await attempt(`${name}: earlier versions`, () => platform.versions.list(id));
      for (const version of (versions ?? []).toReversed()) {
        signal?.throwIfAborted();
        const what = `${name}: version of ${version.at.slice(0, 10)}`;
        const old = await attempt(what, () => platform.versions.get(id, version.id));
        if (old === undefined) continue;
        const entry = `versions/${n}-${saved.versions.length}.json.gz`;
        // What an old version only lists may be cleaned up; that is not a loss.
        const kept = await storedWithoutLost(old, platform.blobs);
        if ((await keep(entry, what, kept)) === undefined) continue;
        const { at, label, reason } = version;
        saved.versions.push({ at, label, reason, entry });
      }
      contents.projects.push(saved);
    }
    referencedHashes(contents.kits, used);
    referencedHashes(contents.records, used);

    // What does not even turn up in a list any more.
    const seen = new Set(list.map((p) => p.id));
    for (const stored of (await attempt("Search for damage", platform.blobs.unreadable)) ?? []) {
      const at = stored.indexOf("/");
      const [kind, key] = [stored.slice(0, at), stored.slice(at + 1)];
      if (kind === "documents" && !seen.has(key)) missing.push(`Project ${key}`);
      if (kind === "history") {
        const name = list.find((p) => p.id === key)?.name ?? `Project ${key}`;
        missing.push(`${name}: earlier versions`);
      }
      if (kind === "kits") missing.push(`Brand kit ${key}`);
      if (kind === "records") missing.push(`Saved: ${key.replace("_", ", ")}`);
    }
    let lost = 0;
    let done = 0;
    for (const sha of used) {
      signal?.throwIfAborted();
      onStep?.(0.5 + (done++ / used.size) * 0.2);
      const file = await wholeFile(platform, sha);
      if (!file) {
        lost++;
        continue;
      }
      contents.files[sha] = { mime: file.type, ...(large.has(sha) && { large: true }) };
      entries.push({ name: `files/${sha}`, data: file });
    }
    if (lost > 0) missing.push(`${lost} ${lost === 1 ? "file" : "files"}`);
    contents.missing = [...new Set(missing)];
    const listed = await pack(contents, MAX_LIST_BYTES);
    if (!listed) throw new Error("Your saved items are too large for one backup");
    entries.push({ name: "contents.json.gz", data: listed });
    if (entries.length > MAX_ENTRIES) throw new Error("There are too many files for one backup");
    const file = await writeZip(entries);
    onStep?.(1);
    return {
      file,
      name: `Rune-${at.slice(0, 10)}${BACKUP_ENDING}`,
      projects: contents.projects.length,
      missing: contents.missing,
    };
  } finally {
    release();
  }
}

export interface Counted {
  added: number;
  /** Here already. They stay as they are, also where the backup has something else. */
  stayed: number;
}

/** Everything in the backup is counted once. Projects are named. */
export interface Restored {
  /** Projects that were not on this device. */
  added: string[];
  /** Projects that differ from the one on this device, by the names they came in under. */
  copies: string[];
  /** Projects that are here already, exactly as in the backup. */
  stayed: string[];
  /** Projects that were damaged already when they were backed up. */
  damaged: string[];
  /** Earlier versions of which the same is true. */
  damagedVersions: number;
  /** What was not in reach when the backup was made. */
  missing: string[];
  kits: Counted;
  records: Counted;
  files: Counted;
  /** They count from the next start of Rune. */
  settings: Counted;
}

export type RestoreResult = ({ ok: true } & Restored) | { ok: false; message: string };

const isContents = (value: unknown): value is Contents => {
  const c = value as Partial<Contents> | null;
  return (
    c?.format === "rune-backup" &&
    typeof c.version === "number" &&
    Array.isArray(c.projects) &&
    Array.isArray(c.kits) &&
    Array.isArray(c.missing) &&
    typeof c.settings === "object" &&
    c.settings !== null &&
    typeof c.records === "object" &&
    c.records !== null &&
    typeof c.files === "object" &&
    c.files !== null
  );
};

const NOT_ONE = "This is not a Rune backup, or it is damaged.";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export async function restoreBackup(
  platform: PlatformAdapter,
  file: Blob,
  { onStep, signal }: Steps = {},
): Promise<RestoreResult> {
  let zip: ZipReader;
  let contents: Contents;
  try {
    zip = await openZip(file, MAX_ENTRIES);
    const read = await unpack(zip, "contents.json.gz", MAX_LIST_BYTES);
    if (!isContents(read)) return { ok: false, message: NOT_ONE };
    contents = read;
  } catch {
    return { ok: false, message: NOT_ONE };
  }
  if (contents.version > BACKUP_VERSION) {
    return { ok: false, message: "Made with a newer version of Rune. Update Rune to restore it." };
  }

  // All of it is read once before anything is stored.
  const files: { sha: string; data: Blob; mime: string; large: boolean }[] = [];
  try {
    const known = Object.entries(contents.files);
    const texts = contents.projects.flatMap((p) => [p.entry, ...p.versions.map((v) => v.entry)]);
    const all = known.length + texts.length;
    let done = 0;
    const next = () => {
      signal?.throwIfAborted();
      onStep?.((done++ / all) * 0.5);
    };
    const named = new Map(zip.entries.map((e) => [e.name, e]));
    for (const [sha, { mime, large }] of known) {
      next();
      const entry = named.get(`files/${sha}`);
      if (!entry?.stored) return { ok: false, message: NOT_ONE };
      const data = await zip.raw(entry);
      // Never under a name that is not its own: other projects may use the same file.
      if ((await sha256File(data)) !== sha) return { ok: false, message: NOT_ONE };
      files.push({ sha, data, mime, large: large === true });
    }
    for (const entry of texts) {
      next();
      await unpack(zip, entry, MAX_DOCUMENT_BYTES);
    }
  } catch {
    signal?.throwIfAborted();
    return { ok: false, message: NOT_ONE };
  }

  const none = (): Counted => ({ added: 0, stayed: 0 });
  const result: Restored = {
    added: [],
    copies: [],
    stayed: [],
    damaged: [],
    damagedVersions: 0,
    missing: contents.missing.map(String),
    kits: none(),
    records: none(),
    files: none(),
    settings: none(),
  };
  const release = platform.blobs.holdForEditor();
  try {
    // The files first: a project that is there finds everything it needs.
    for (const [n, { sha, data, mime, large }] of files.entries()) {
      signal?.throwIfAborted();
      onStep?.(0.5 + (n / files.length) * 0.3);
      if (await platform.blobs.has(sha)) {
        result.files.stayed++;
        continue;
      }
      result.files.added++;
      if (large) await platform.blobs.putFile(data, mime, { sha256: sha });
      else await platform.blobs.put(new Uint8Array(await data.arrayBuffer()), mime);
    }

    addSettings(contents.settings, result.settings);
    for (const [name, list] of Object.entries(contents.records)) {
      for (const [key, value] of Object.entries(list)) {
        if ((await platform.records.get(name, key)) !== undefined) result.records.stayed++;
        else {
          await platform.records.put(name, key, value);
          result.records.added++;
        }
      }
    }
    for (const kit of contents.kits) {
      const beside = { ...kit, name: besideName(kit.name) };
      const kits = await platform.kits.list();
      if (kits.some((k) => same(k, kit) || same({ ...k, id: kit.id }, beside))) {
        result.kits.stayed++;
        continue;
      }
      const taken = kits.some((k) => k.id === kit.id);
      await platform.kits.put(taken ? { ...beside, id: createId("k") } : kit);
      result.kits.added++;
    }

    for (const [n, saved] of contents.projects.entries()) {
      signal?.throwIfAborted();
      onStep?.(0.8 + (n / contents.projects.length) * 0.2);
      const doc = await readProject(zip, saved.entry);
      if (!doc) {
        result.damaged.push(saved.name);
        continue;
      }
      // Asked in the same step as the write, so nothing that appears meanwhile is written over.
      const options = {
        cloud: null,
        updatedAt: saved.updatedAt,
        when: (stored: ProjectSummary | undefined) => stored === undefined,
      };
      let id = doc.id;
      if (
        (await platform.projects.get(id)) === undefined &&
        (await platform.projects.put(doc, options))
      ) {
        result.added.push(doc.meta.name);
      } else {
        const beside = {
          ...doc,
          id: createId("d"),
          meta: { ...doc.meta, name: besideName(doc.meta.name) },
        };
        const twin = await findTwin(platform, doc, beside);
        if (twin) {
          id = twin.id;
          await platform.projects.setDeleted(id, null);
          result.stayed.push(twin.meta.name);
        } else {
          id = beside.id;
          await platform.projects.put(beside, options);
          result.copies.push(beside.meta.name);
        }
      }
      const times = new Set((await platform.versions.list(id)).map((v) => v.at));
      for (const version of saved.versions) {
        if (times.has(version.at)) continue;
        const old = await readProject(zip, version.entry);
        if (!old) {
          result.damagedVersions++;
          continue;
        }
        const { at, label, reason } = version;
        await platform.versions.add({ ...old, id }, { at, label, reason });
      }
    }
    onStep?.(1);
    return { ok: true, ...result };
  } finally {
    release();
  }
}

const besideName = (name: string) => `${name.slice(0, 180)} (from backup)`;

/** The project as the backup has it, under its own id or as it came in beside another one before. */
async function findTwin(
  { projects }: PlatformAdapter,
  doc: RuneDocument,
  beside: RuneDocument,
): Promise<RuneDocument | null> {
  const names = (await projects.list()).filter((p) => p.name === beside.meta.name);
  for (const id of [doc.id, ...names.map((p) => p.id)]) {
    const here = loadDocument(await projects.get(id));
    if (here.ok && same(here.doc, id === doc.id ? doc : { ...beside, id })) return here.doc;
  }
  return null;
}

/** Null when it was damaged already: that does not keep the others from coming back. */
async function readProject(zip: ZipReader, entry: string): Promise<RuneDocument | null> {
  const read = loadDocument(await unpack(zip, entry, MAX_DOCUMENT_BYTES));
  return read.ok ? read.doc : null;
}
