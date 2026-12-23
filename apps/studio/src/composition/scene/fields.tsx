import {
  type Composition,
  compositionReaches,
  type LayerOf,
  type Material,
  type Operation,
  type RuneDocument,
  type Scene,
} from "@rune/document";
import { resolveColor } from "@rune/motion";
import { useShownDoc } from "../context.tsx";
import { PropLine } from "../inspector/parts.tsx";
import { layerProps, type Prop } from "../properties.ts";
import { footageComposition } from "./build.ts";

/** Pieces shared by the sections of a scene. */

export interface SceneContext {
  comp: Composition;
  layer: LayerOf<"scene">;
  scene: Scene;
}

/** Listing a scene's values is work; a linked layer stays the same until something changes. */
const known = new WeakMap<LayerOf<"scene">, Prop[]>();

/**
 * The layer's properties under one object, material or the scene itself, by the rest of their path.
 * Disabled ones are shown as locked.
 */
export function valuesUnder(layer: LayerOf<"scene">, at: string, disabled: boolean) {
  let all = known.get(layer);
  if (!all) {
    all = layerProps(layer);
    known.set(layer, all);
  }
  return new Map(
    all
      .filter((p) => p.path.startsWith(at))
      .map((p) => [
        p.path.slice(at.length),
        {
          ...p,
          ...(disabled && { locked: true }),
        },
      ]),
  );
}

export function Rows({
  layerId,
  values,
  keys,
}: {
  layerId: string;
  values: ReadonlyMap<string, Prop>;
  keys: readonly string[];
}) {
  return keys.map((key) => {
    const prop = values.get(key);
    return prop ? <PropLine key={prop.path} layerId={layerId} prop={prop} /> : null;
  });
}

export function Swatch({ material }: { material: Material | undefined }) {
  const doc = useShownDoc();
  const [r, g, b] = resolveColor(doc, material?.color.v ?? "#000000");
  return (
    <span
      className="sc-dot"
      style={{ background: `rgb(${r * 255} ${g * 255} ${b * 255})` }}
      aria-hidden
    />
  );
}

export type Texture = NonNullable<NonNullable<Material["maps"]>["color"]>;

/** What can be laid onto a surface: a picture, a composition, or footage through one. */
export function pictureOptions(doc: RuneDocument, comp: Composition) {
  return [
    ["", "None"] as const,
    ...Object.values(doc.assets).flatMap((a) =>
      a.kind === "image" ? [[`asset:${a.id}`, a.name] as const] : [],
    ),
    ...Object.values(doc.compositions ?? {})
      .filter((c) => !compositionReaches(doc, c.id, comp.id))
      .map((c) => [`comp:${c.id}`, c.name] as const),
    ...Object.values(doc.assets).flatMap((a) =>
      a.kind === "video" ? [[`video:${a.id}`, `${a.name} (footage)`] as const] : [],
    ),
  ];
}

export const pictureValue = (texture: Texture | undefined) =>
  !texture
    ? ""
    : texture.source.kind === "asset"
      ? `asset:${texture.source.assetId}`
      : `comp:${texture.source.compId}`;

/** The chosen picture as a texture, with what has to be made first, and how wide it is. */
export function pictureFor(
  doc: RuneDocument,
  value: string,
  before: Texture | undefined,
): { texture: Texture | undefined; ops: Operation[]; aspect: number | null } {
  const [kind, id = ""] = value.split(":");
  const { source: _source, ...placed } = before ?? {};
  const asset = doc.assets[id];
  const size = asset?.kind === "image" || asset?.kind === "video" ? asset.storage : null;
  let aspect = size ? size.width / size.height : null;
  if (kind === "asset") {
    return { texture: { ...placed, source: { kind: "asset", assetId: id } }, ops: [], aspect };
  }
  if (kind === "comp") {
    const c = doc.compositions?.[id];
    aspect = c ? c.width / c.height : null;
    return {
      texture: { ...placed, source: { kind: "comp", compId: id, offset: 0 } },
      ops: [],
      aspect,
    };
  }
  if (kind === "video" && asset?.kind === "video") {
    const made = footageComposition(
      asset,
      Object.values(doc.compositions ?? {}).map((c) => c.name),
    );
    return {
      texture: { ...placed, source: { kind: "comp", compId: made.compId, offset: 0 } },
      ops: made.ops,
      aspect,
    };
  }
  return { texture: undefined, ops: [], aspect: null };
}
