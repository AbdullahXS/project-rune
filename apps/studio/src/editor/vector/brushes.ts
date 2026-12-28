/** Ready brushes, and the drawings a brush can be made of. */
import type { Asset, Brush, Motif, VectorAsset } from "@rune/document";
import { motifFrom, SHAPES } from "@rune/graphics";
import { nodeLabel } from "./labels.ts";
import { childrenOf } from "./model.ts";

export type BrushKind = Brush["kind"];
export type MotifBrush = Exclude<Brush, { kind: "pen" }>;

export interface MotifChoice {
  key: string;
  label: string;
  motif: Motif;
}

let basics: MotifChoice[] | null = null;
/** Something to start from in a project without drawings. */
export function basicMotifs(): MotifChoice[] {
  basics ??= ["ellipse", "star", "heart", "arrow", "diamond", "blob"].flatMap((id) => {
    const shape = SHAPES.find((s) => s.id === id);
    const motif = shape && motifFrom(shape.create(undefined, { fill: "#000000" }));
    return shape && motif ? [{ key: `basic:${id}`, label: shape.name, motif }] : [];
  });
  return basics;
}

/** Shapes of this drawing (without the ones being painted) and other drawings of the project. */
export function ownMotifs(
  asset: VectorAsset,
  assets: Readonly<Record<string, Asset>>,
  except: readonly string[],
): { here: MotifChoice[]; project: MotifChoice[] } {
  const here = childrenOf(asset, null)
    .filter((id) => !except.includes(id) && !asset.nodes[id]?.hidden)
    .slice(0, 40)
    .flatMap((id) => {
      const motif = motifFrom(asset, [id]);
      const node = asset.nodes[id];
      return motif && node ? [{ key: `here:${id}`, label: nodeLabel(node), motif }] : [];
    });
  const project = Object.values(assets)
    .filter((a): a is VectorAsset => a.kind === "vector" && a.id !== asset.id)
    .slice(-60)
    .flatMap((a) => {
      const motif = motifFrom(a);
      return motif ? [{ key: `asset:${a.id}`, label: a.name, motif }] : [];
    });
  return { here, project };
}

/** A new brush of a kind. It keeps the motif of the one before. */
export function newBrush(kind: BrushKind, before: Brush | undefined, fallback: MotifChoice): Brush {
  if (kind === "pen") return { kind, angle: 45, flat: 0.2 };
  const old = before && before.kind !== "pen" ? before : null;
  const basic = fallback.key.startsWith("basic:");
  const tint = old ? old.tint : basic || undefined;
  const base = { motif: old?.motif ?? fallback.motif, ...(tint && { tint }) };
  if (kind === "art") return { kind, ...base };
  if (kind === "pattern") return { kind, ...base, gap: 0.1 };
  return {
    kind,
    ...base,
    spacing: 1.4,
    turn: 0,
    follow: true,
    varySize: 0.4,
    varySpacing: 0.3,
    varyTurn: 0.2,
    spread: 0.3,
    seed: 1,
  };
}

/** A motif as a drawing of its own, to be shown. */
export const motifAsset = (
  motif: Motif,
  tint?: VectorAsset["nodes"][string]["fill"],
): VectorAsset => {
  const nodes: VectorAsset["nodes"] = {};
  motif.parts.forEach((part, i) => {
    const { fillGradient, ...rest } = part;
    const id = `v_part${String(i).padStart(4, "0")}`;
    nodes[id] = {
      ...rest,
      ...(fillGradient && !tint && { fillGradient }),
      ...(tint && { fill: tint }),
      id,
      type: "path",
    };
  });
  return {
    id: "a_motif0001",
    kind: "vector",
    name: "Motif",
    viewBox: [0, 0, motif.width, motif.height],
    nodes,
    rootIds: Object.keys(nodes),
    origin: "generated",
  };
};
