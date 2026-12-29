/** Turns a source picture and its corrections into a new file, in a worker. */
import type {
  Asset,
  ImageAsset,
  NodeProps,
  Operation,
  PictureAdjust,
  RuneDocument,
} from "@rune/document";
import { createId, followersOf } from "@rune/document";
import { getPlatform } from "../../platform/index.ts";
import type { FromPixels, ToPixels } from "./pixel-protocol.ts";

type Made = Extract<FromPixels, { blob: Blob }>;
const waiting = new Map<number, { resolve(made: Made): void; reject(error: Error): void }>();
const files = new Map<string, Promise<Blob>>();
let worker: Worker | null = null;
let last = 0;

function start(): Worker {
  const made = new Worker(new URL("./pixels.worker.ts", import.meta.url), { type: "module" });
  made.onmessage = ({ data }: MessageEvent<FromPixels>) => {
    const job = waiting.get(data.id);
    waiting.delete(data.id);
    if ("error" in data) job?.reject(new Error(data.error));
    else job?.resolve(data);
  };
  made.onerror = () => {
    // A worker that crashed is replaced on the next request.
    for (const job of waiting.values()) job.reject(new Error("The picture worker stopped"));
    waiting.clear();
    made.terminate();
    worker = null;
  };
  return made;
}

/** The stored file of a picture. Only the last few are kept. */
function fileOf(storage: ImageAsset["storage"]): Promise<Blob> {
  let file = files.get(storage.sha256);
  if (!file) {
    file = getPlatform()
      .blobs.get(storage.sha256)
      .then((found) => {
        if (!found) throw new Error("The picture file is missing");
        return new Blob([found.bytes as Uint8Array<ArrayBuffer>], { type: storage.mime });
      });
    files.set(storage.sha256, file);
    file.catch(() => files.delete(storage.sha256));
    if (files.size > 3) files.delete(files.keys().next().value as string);
  }
  return file;
}

export interface DevelopOptions {
  /** The mask `adjust` names, from `maskOf`. */
  mask?: ImageAsset["storage"] | undefined;
  max?: number;
  mime?: ToPixels["mime"];
  quality?: number;
}

export async function develop(
  storage: ImageAsset["storage"],
  adjust: PictureAdjust,
  options: DevelopOptions = {},
): Promise<Made> {
  const { mask } = options;
  if (adjust.mask && !mask) throw new Error("The mask is missing");
  const [file, maskFile] = await Promise.all([fileOf(storage), mask ? fileOf(mask) : null]);
  worker ??= start();
  const id = ++last;
  const mime =
    options.mime ??
    (storage.mime === "image/jpeg" && !adjust.cutout && !adjust.mask ? "image/jpeg" : "image/webp");
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker?.postMessage({
      id,
      sha: storage.sha256,
      file,
      ...(mask && maskFile && { mask: { sha: mask.sha256, file: maskFile } }),
      adjust,
      max: options.max ?? 4096,
      mime,
      quality: options.quality ?? 0.92,
    } satisfies ToPixels);
  });
}

/** Keeps a made file with the project and describes it for an asset. */
export async function keep(made: Made): Promise<ImageAsset["storage"]> {
  const mime = made.blob.type as ImageAsset["storage"]["mime"];
  const info = await getPlatform().blobs.put(new Uint8Array(await made.blob.arrayBuffer()), mime);
  return {
    key: `local/${info.sha256}`,
    mime,
    bytes: info.size,
    width: made.width,
    height: made.height,
    sha256: info.sha256,
  };
}

/** The untouched picture behind the shown one, and the corrections between them. */
export function sourceOf(
  assets: RuneDocument["assets"],
  asset: ImageAsset,
): { source: ImageAsset; adjust: PictureAdjust } {
  const source = asset.edit ? assets[asset.edit.source] : undefined;
  return source?.kind === "image" && asset.edit
    ? { source, adjust: asset.edit.adjust }
    : { source: asset, adjust: {} };
}

/** The stored mask that corrections name. */
export function maskOf(
  assets: RuneDocument["assets"],
  adjust: PictureAdjust,
): ImageAsset["storage"] | undefined {
  const mask = adjust.mask ? assets[adjust.mask.asset] : undefined;
  return mask?.kind === "image" ? mask.storage : undefined;
}

/** Whether only one place in the whole project shows this asset. */
function usedOnce({ assets: _, ...rest }: RuneDocument, assetId: string): boolean {
  return JSON.stringify(rest).split(`"${assetId}"`).length === 2;
}

type ImageNode = { id: string; type: "image"; props: NodeProps<"image"> };

/** Operations that show `storage` (or the untouched source, when null) in one placed picture. */
export function showOps(
  doc: RuneDocument,
  node: ImageNode,
  source: ImageAsset,
  adjust: PictureAdjust,
  storage: ImageAsset["storage"] | null,
): Operation[] {
  const current = node.props.assetId ? doc.assets[node.props.assetId] : undefined;
  // The same picture in other sizes changes along, so it does not count as another place.
  const along = followersOf(doc, node.id, "props.assetId");
  const others = Object.entries(doc.nodes).filter(([id]) => !along.includes(id));
  const own =
    current?.kind === "image" &&
    current.edit &&
    usedOnce({ ...doc, nodes: Object.fromEntries(others) }, current.id);
  const show = (assetId: string): Operation[] =>
    [node.id, ...along].map((nodeId) => ({
      type: "node.updateProps",
      params: { nodeId, props: { assetId } },
    }));
  // A mask goes with the last picture it cuts out.
  const old = own ? current.edit?.adjust.mask?.asset : undefined;
  const shared = Object.values(doc.assets).some(
    (a) => a.kind === "image" && a.id !== current?.id && a.edit?.adjust.mask?.asset === old,
  );
  const dropMask = (kept?: string): Operation[] =>
    old && old !== kept && doc.assets[old] && !shared
      ? [{ type: "asset.remove", params: { assetId: old } }]
      : [];
  if (!storage) {
    if (current?.id === source.id) return [];
    return [
      ...show(source.id),
      ...(own ? [{ type: "asset.remove", params: { assetId: (current as Asset).id } }] : []),
      ...dropMask(),
    ] as Operation[];
  }
  const edit = { source: source.id, adjust };
  // A version nobody else shows is changed in place; otherwise the others keep theirs.
  if (own && current.edit?.source === source.id) {
    return [
      { type: "asset.replace", params: { asset: { ...current, storage, edit } } },
      ...dropMask(adjust.mask?.asset),
    ];
  }
  const asset: ImageAsset = {
    id: createId("a"),
    kind: "image",
    name: source.name,
    origin: source.origin,
    ...(source.credit && { credit: source.credit }),
    storage,
    edit,
  };
  return [
    { type: "asset.add", params: { asset } },
    ...show(asset.id),
    ...(own ? [{ type: "asset.remove", params: { assetId: current.id } }] : []),
    ...dropMask(adjust.mask?.asset),
  ] as Operation[];
}
