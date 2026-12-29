/** An SVG file as one drawing. For files with text and pictures see `readSvg` and `@rune/import`. */
import { createId, type VectorAsset, VectorAssetSchema } from "@rune/document";
import { assetBounds } from "./geometry.ts";
import { type ImportSvgOptions, readSvg } from "./svg-read.ts";

/** What became of the file: each warning is either something changed or something dropped. */
export interface ImportChanges {
  kept: string[];
  changed: string[];
  dropped: string[];
}

export type ImportSvgResult =
  | { ok: true; asset: VectorAsset; warnings: string[]; changes: ImportChanges }
  | { ok: false; reason: string };

const WAS_DROPPED = /dropped|removed|ignored|left out|no longer|Only simple class selectors/;
export const wasDropped = (warning: string): boolean => WAS_DROPPED.test(warning);

function changesOf(asset: VectorAsset, warnings: readonly string[]): ImportChanges {
  const all = Object.values(asset.nodes);
  const count = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? "" : "s"}`] : []);
  return {
    kept: [
      ...count(all.filter((n) => n.type !== "group").length, "shape"),
      ...count(all.filter((n) => n.type === "group").length, "group"),
      ...count(all.filter((n) => n.fillGradient).length, "gradient"),
    ],
    changed: warnings.filter((w) => !wasDropped(w)),
    dropped: warnings.filter(wasDropped),
  };
}

/** Convert untrusted SVG into a Rune vector asset. Text and pictures are named, not kept. */
export function importSvg(source: string, options: ImportSvgOptions = {}): ImportSvgResult {
  const read = readSvg(source, options);
  if (!read.ok) return read;
  const ids = options.ids ?? createId;
  const draft: VectorAsset = {
    id: ids("a"),
    kind: "vector",
    name: (options.name ?? "").trim().slice(0, 120) || "Imported SVG",
    viewBox: read.viewBox ?? [0, 0, 0, 0],
    nodes: read.nodes,
    rootIds: read.pieces.flatMap((p) => (p.kind === "shape" ? [p.id] : [])),
    origin: "imported",
  };
  if (!read.viewBox) {
    const found = assetBounds(draft);
    draft.viewBox = found
      ? [found.x, found.y, Math.max(1, found.width), Math.max(1, found.height)]
      : [0, 0, 100, 100];
  }
  const parsed = VectorAssetSchema.safeParse(draft);
  if (!parsed.success)
    return { ok: false, reason: "The drawing uses values outside the supported range" };
  return {
    ok: true,
    asset: parsed.data,
    warnings: read.warnings,
    changes: changesOf(parsed.data, read.warnings),
  };
}
