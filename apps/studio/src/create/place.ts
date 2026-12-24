/** Putting made or chosen material into the project: each action is one undo step. */
import {
  type Asset,
  createId,
  type Gradient,
  type ImageAsset,
  type Operation,
  type Recipe,
  type VectorAsset,
} from "@rune/document";
import { run, styleOp } from "../editor/commands.ts";
import { centrePlacement, insertNode } from "../editor/insert.ts";
import { viewRootId } from "../editor/selection.ts";
import { placedSize } from "../editor/vector/drag-place.ts";
import { getPlatform } from "../platform/index.ts";
import type { EditorStore } from "../store/editor-store.ts";
import { rasterise, tokenColour } from "./svg.ts";

/** Stores the file and describes it. The caller adds the asset. */
export async function imageAsset(
  blob: Blob,
  name: string,
  size: { width: number; height: number },
  more: { recipe?: Recipe; origin?: ImageAsset["origin"] } = {},
): Promise<ImageAsset> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const mime = blob.type as ImageAsset["storage"]["mime"];
  const info = await getPlatform().blobs.put(bytes, mime);
  return {
    id: createId("a"),
    kind: "image",
    name: name.slice(0, 120),
    origin: more.origin ?? "generated",
    ...(more.recipe && { recipe: more.recipe }),
    // Only the two numbers: callers pass objects that carry more.
    storage: {
      key: `local/${info.sha256}`,
      mime,
      bytes: info.size,
      width: size.width,
      height: size.height,
      sha256: info.sha256,
    },
  };
}

export const addOp = (asset: Asset): Operation => ({ type: "asset.add", params: { asset } });

export const keep = (store: EditorStore, asset: Asset) =>
  run(store, [addOp(asset)], `Add ${asset.name}`.slice(0, 100));

/** As an element in the middle of the view. */
export function place(store: EditorStore, asset: VectorAsset | ImageAsset): boolean {
  const size = placedSize(asset);
  const at = centrePlacement(store, "rectangle");
  return asset.kind === "vector"
    ? Boolean(insertNode(store, "rectangle", { ...at, size }, { vector: asset }))
    : Boolean(
        insertNode(
          store,
          "image",
          { ...at, size },
          { assetId: asset.id, assetOps: [addOp(asset)] },
        ),
      );
}

/** The selected element, or else the page itself. */
const target = (store: EditorStore) => {
  const s = store.getState();
  return s.selection && s.doc.nodes[s.selection] ? s.selection : viewRootId(s);
};

/** As the background of the selected element or the page. Artwork is turned into pixels. */
export async function asBackground(
  store: EditorStore,
  asset: VectorAsset | ImageAsset,
  repeat = false,
): Promise<boolean> {
  let picture = asset;
  if (picture.kind === "vector") {
    const made = await rasterise(picture, tokenColour(store.getState().doc));
    picture = await imageAsset(made.blob, picture.name, made, {
      ...(picture.recipe && { recipe: picture.recipe }),
    });
  }
  const nodeId = target(store);
  const layer = {
    assetId: picture.id,
    size: repeat ? ("auto" as const) : ("cover" as const),
    position: "center" as const,
    repeat,
  };
  return run(
    store,
    [
      addOp(picture),
      styleOp(store, nodeId, { backgroundAsset: layer }, [
        "backgroundLayers",
        "backgroundGradient",
      ]),
    ],
    "Set background",
  );
}

export const gradientBackground = (store: EditorStore, gradient: Gradient) =>
  run(
    store,
    [
      styleOp(store, target(store), { backgroundGradient: gradient }, [
        "backgroundLayers",
        "backgroundAsset",
      ]),
    ],
    "Set gradient",
  );

/** A rectangle that carries the gradient, editable like any shape. */
export function gradientAsset(name: string, gradient: Gradient): VectorAsset {
  const id = createId("v");
  return {
    id: createId("a"),
    kind: "vector",
    name: name.slice(0, 120),
    viewBox: [0, 0, 400, 300],
    nodes: {
      [id]: {
        id,
        type: "rect",
        x: 0,
        y: 0,
        width: 400,
        height: 300,
        fill: gradient.stops[0]?.color ?? "#808080",
        fillGradient: gradient,
      },
    },
    rootIds: [id],
    origin: "drawn",
  };
}
