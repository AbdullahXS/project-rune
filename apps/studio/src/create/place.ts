/** Putting made or chosen material into the project: each action is one undo step. */
import {
  type Asset,
  createId,
  createLayer,
  type Gradient,
  type ImageAsset,
  type Layer,
  type Operation,
  type Recipe,
  type VectorAsset,
} from "@rune/document";
import { ink } from "../composition/ink.ts";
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

/** Artwork in the project's text colour alone, such as an icon, in a colour that shows on the film. */
function visible(asset: VectorAsset, colour: string): VectorAsset {
  const isText = (paint: unknown) =>
    typeof paint === "object" && paint !== null && "token" in paint && paint.token === "color.text";
  const nodes = Object.values(asset.nodes);
  const paints = nodes.flatMap((n) => [n.fill, n.stroke]).filter((v) => v && v !== "none");
  if (nodes.some((n) => n.fillGradient) || !paints.length || !paints.every(isText)) return asset;
  return {
    ...asset,
    nodes: Object.fromEntries(
      Object.entries(asset.nodes).map(([id, n]) => [
        id,
        {
          ...n,
          ...(isText(n.fill) && { fill: colour }),
          ...(isText(n.stroke) && { stroke: colour }),
        },
      ]),
    ) as VectorAsset["nodes"],
  };
}

/** While a film is open, material becomes a layer of it: inside the frame, or filling it from behind. */
function toFilm(store: EditorStore, given: VectorAsset | ImageAsset, fill: boolean) {
  const { doc, compositionId } = store.getState();
  const comp = compositionId ? doc.compositions?.[compositionId] : undefined;
  if (!comp) return null;
  const known = Boolean(doc.assets[given.id]);
  const asset =
    given.kind === "vector" && !known ? visible(given, ink(doc, comp.background)) : given;
  const [width, height] =
    asset.kind === "image"
      ? [asset.storage.width, asset.storage.height]
      : [asset.viewBox[2], asset.viewBox[3]];
  const [across, down] = [comp.width / (width || 1), comp.height / (height || 1)];
  // Small icons grow to be seen, large pictures shrink to fit.
  const small = Math.max(1, Math.min(across, down) / 3);
  const k = fill ? Math.max(across, down) : Math.min(across, down, small);
  const layer = createLayer(comp, asset.kind, {
    name: asset.name,
    props: { assetId: asset.id },
    transform: { scale: { v: [k, k] } },
  }) as Layer;
  const index = fill ? 0 : comp.layerOrder.length;
  const add: Operation = {
    type: "layer.add",
    params: { compositionId: comp.id, layers: [layer], index },
  };
  return run(store, [...(known ? [] : [addOp(asset)]), add], `Add ${asset.name}`.slice(0, 100));
}

/** As an element in the middle of the view. */
export function place(store: EditorStore, asset: VectorAsset | ImageAsset): boolean {
  const inFilm = toFilm(store, asset, false);
  if (inFilm !== null) return inFilm;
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
  const inFilm = toFilm(store, asset, true);
  if (inFilm !== null) return inFilm;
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
  toFilm(store, gradientAsset("Gradient", gradient), true) ??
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
