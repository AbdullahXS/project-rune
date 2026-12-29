/** Everything of a job in one zip: the project, final files, originals, fonts and licences. */
import { type Asset, outputPages, type RuneDocument } from "@rune/document";
import { strToU8 } from "fflate";
import { svgText } from "../create/svg.ts";
import { runeFileOf } from "../features/project-files.ts";
import { runeFileName } from "../features/rune-file.ts";
import { openZip, writeZip, type ZipInput } from "../features/zip.ts";
import { UNKNOWN } from "../licences/check.ts";
import { getPlatform } from "../platform/index.ts";
import { KIND_NAMES, SHELF_NAMES, shelfOf } from "./kinds.ts";
import { extensionOf, fileName } from "./names.ts";
import { isCopy, masksOf, usedAssets } from "./used.ts";

export interface HandOver {
  /** Finished files made elsewhere, such as an exported film. */
  added: readonly File[];
  /** Make the formats that suit the work. */
  finals: boolean;
  project: boolean;
  originals: boolean;
  fonts: boolean;
}
export interface HandOverResult {
  file: Blob;
  name: string;
  /** What could not be put in, in words. */
  notes: string[];
}

/** Two files never take the same name, on systems that ignore capitals as well. */
export function namer() {
  const taken = new Set<string>();
  return (path: string): string => {
    const slash = path.lastIndexOf("/");
    const dot = path.lastIndexOf(".");
    const at = dot > slash + 1 ? dot : path.length;
    let next = path;
    for (let n = 2; taken.has(next.toLowerCase()); n++) {
      next = `${path.slice(0, at)}-${n}${path.slice(at)}`;
    }
    taken.add(next.toLowerCase());
    return next;
  };
}

/** The name with the ending of its type, once. */
export function named(name: string, mime: string): string {
  const ending = extensionOf(mime);
  const clean = fileName(name);
  if (!ending || clean.toLowerCase().endsWith(ending)) return clean;
  return `${clean.replace(/\.(jpe?g|png|gif|webp|avif|woff2?|[to]tf|mp4|webm|mov)$/i, "")}${ending}`;
}

const cell = (text: string) => {
  // A table program would run what begins like a formula.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

export interface LicenceLine {
  file: string;
  asset: Asset;
  proof: string;
}
const HEAD = ["File", "Name", "Kind", "Author", "Licence", "Source", "Ends", "Note", "Proof"];

export function licenceTable(lines: readonly LicenceLine[]): string {
  const rows = lines.map(({ file, asset, proof }) => {
    const { credit } = asset;
    const made = "origin" in asset && (asset.origin === "generated" || asset.origin === "drawn");
    return [
      file,
      asset.name,
      KIND_NAMES[asset.kind],
      credit?.author ?? "",
      credit?.license ?? (made ? "Made in this project" : UNKNOWN),
      credit?.sourceUrl ?? "",
      credit?.until ?? "",
      credit?.note ?? "",
      proof,
    ];
  });
  // With the mark that lets a table program read letters of every language.
  return `\ufeff${[HEAD, ...rows].map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}

export async function handOver(
  doc: RuneDocument,
  parts: HandOver,
  options: {
    activePageId: string;
    signal: AbortSignal;
    onProgress: (done: number, label: string) => void;
    finals?: typeof makeFinals;
  },
): Promise<HandOverResult> {
  const { signal, onProgress } = options;
  const { blobs } = getPlatform();
  const root = fileName(doc.meta.name);
  const free = namer();
  const inputs: ZipInput[] = [];
  const notes: string[] = [];
  const put = (path: string, data: Blob | Uint8Array, compress = false) => {
    const name = free(`${root}/${path}`);
    inputs.push({ name, data, ...(compress && { compress }) });
    return name.slice(root.length + 1);
  };

  for (const file of parts.added) put(`Final files/${fileName(file.name)}`, file);
  if (parts.finals && outputPages(doc).length > 0) {
    const make = options.finals ?? makeFinals;
    const made = await make(doc, options.activePageId, signal, (done, label) =>
      onProgress(done * 0.6, label),
    );
    for (const { name, data } of made.files) put(`Final files/${name}`, data, true);
    notes.push(...made.notes);
  }
  signal.throwIfAborted();

  const masks = masksOf(doc.assets);
  const used = usedAssets(doc);
  const assets = Object.values(doc.assets).filter(
    (a) => !masks.has(a.id) && !isCopy(a, doc.assets) && (a.kind === "font" || used.has(a.id)),
  );
  const lines: LicenceLine[] = [];
  let missing = 0;
  for (const [i, asset] of assets.entries()) {
    signal.throwIfAborted();
    onProgress(0.6 + (0.3 * i) / assets.length, asset.name);
    const wanted = asset.kind === "font" ? parts.fonts : parts.originals;
    let path = "";
    if (wanted) {
      const folder =
        asset.kind === "font" ? "Fonts" : `Originals/${SHELF_NAMES[shelfOf(asset.kind)]}`;
      if (asset.kind === "vector") {
        const colour = (token: string) => doc.dna.color[token.replace(/^color\./, "")]?.value;
        const text = svgText(asset, (token) => colour(token) as string | undefined);
        path = put(`${folder}/${fileName(asset.name)}.svg`, strToU8(text), true);
      } else {
        // The file as it was brought in, where Rune keeps it beside its own reading of it.
        const from = asset.kind === "image" && asset.layers ? asset.layers.original : asset.storage;
        const file = await blobs.getFile(from.sha256);
        if (file) path = put(`${folder}/${named(asset.name, from.mime)}`, file);
        else missing++;
      }
    }
    const paper = asset.credit?.proof;
    const proofFile = paper && (await blobs.getFile(paper.sha256));
    const proof =
      paper && proofFile
        ? put(`Licences/${named(`${asset.name} proof`, paper.mime)}`, proofFile)
        : "";
    if (paper && !proofFile) missing++;
    lines.push({ file: path, asset, proof });
  }
  if (missing > 0) {
    notes.push(`${missing} ${missing === 1 ? "file is" : "files are"} not on this device.`);
  }
  if (lines.length > 0) put("Licences/Licences.csv", strToU8(licenceTable(lines)), true);

  if (parts.project) {
    onProgress(0.92, "Project");
    const packed = await runeFileOf(doc);
    put(`Project/${runeFileName(doc.meta.name)}`, packed.file);
    if (packed.missing > 0 && missing === 0) notes.push("The project lacks files.");
  }
  signal.throwIfAborted();
  onProgress(0.96, "Zip");
  return { file: await writeZip(inputs), name: `${root} hand-over.zip`, notes };
}

/** The first two formats that suit the work, on all pages. */
export async function makeFinals(
  doc: RuneDocument,
  activePageId: string,
  signal: AbortSignal,
  onProgress: (done: number, label: string) => void,
): Promise<{ files: { name: string; data: Uint8Array }[]; notes: string[] }> {
  const { buildExport, defaultSettings, suitedTo, writable } = await import(
    "../editor/export/formats.ts"
  );
  const formats = suitedTo(doc).filter(writable).slice(0, 2);
  const [format, ...also] = formats;
  if (!format) return { files: [], notes: [] };
  const outcome = await buildExport(
    doc,
    { ...defaultSettings(doc, activePageId), format, also, pageIds: outputPages(doc) },
    {
      selection: [],
      signal,
      onProgress: (done, total, label) => onProgress(done / Math.max(1, total), label),
    },
  );
  const notes = [...outcome.warnings, ...outcome.problems.map((p) => `${p.file}: ${p.message}`)];
  if (!outcome.fileName.endsWith(".zip")) {
    const data = new Uint8Array(await outcome.blob.arrayBuffer());
    return { files: [{ name: outcome.fileName, data }], notes };
  }
  const zip = await openZip(outcome.blob, 20_000);
  const files: { name: string; data: Uint8Array }[] = [];
  for (const entry of zip.entries) files.push({ name: entry.name, data: await zip.bytes(entry) });
  return { files, notes };
}
