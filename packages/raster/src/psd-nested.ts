/** Smart objects of Photoshop and layers that hold a picture of their own. */
import type { LinkedFile, PlacedLayer, Psd, Layer as PsdLayer } from "ag-psd";
import type { Picture, PixelLayer } from "./model.ts";
import { type LayerSource, matrixOf, moved, onMatrix, wholeMatrix } from "./source.ts";
import { cornersOf, type Point } from "./transform.ts";

export interface Waiting {
  layerId: string;
  placed: PlacedLayer;
  file: Uint8Array;
}

export function linkedOf(psd: Psd, placed: PlacedLayer): { data: Uint8Array } | null {
  if (placed.type === "image stack") return null;
  const file = psd.linkedFiles?.find((f) => f.id === placed.id);
  return file?.data?.byteLength ? { data: file.data } : null;
}

/** Says what the pixels of a layer are made from. False where no matrix can say how. */
export function attach(
  layer: PixelLayer,
  placed: PlacedLayer,
  inner: Picture,
  active: string,
): boolean {
  const t = placed.nonAffineTransform ?? placed.transform;
  if (!t || t.length < 8 || !t.every((v) => Number.isFinite(v))) return false;
  const points = [0, 2, 4, 6].map((i): Point => ({ x: t[i] as number, y: t[i + 1] as number }));
  const matrix = matrixOf({ x: 0, y: 0, width: inner.width, height: inner.height }, points);
  if (!matrix) return false;
  layer.source = {
    kind: "picture",
    picture: inner,
    active,
    matrix: moved(matrix, -layer.x, -layer.y),
    drawn: layer.surface,
  };
  return true;
}

/** Files also say "bent" of a grid that is quite even. */
export function isBent(warp: PlacedLayer["warp"]): boolean {
  if (!warp?.style || warp.style === "none") return false;
  const mesh = warp.customEnvelopeWarp?.meshPoints;
  if (warp.style !== "custom" || !mesh) return true;
  const across = warp.uOrder ?? 4;
  const down = warp.vOrder ?? 4;
  const [from, to] = [mesh[0], mesh.at(-1)];
  if (!from || !to || across < 2 || down < 2 || mesh.length !== across * down) return true;
  return mesh.some(({ x, y }, i) => {
    const u = (i % across) / (across - 1);
    const v = Math.floor(i / across) / (down - 1);
    const off = Math.hypot(x - from.x - (to.x - from.x) * u, y - from.y - (to.y - from.y) * v);
    return !(off < 0.1);
  });
}

const guid = () => globalThis.crypto.randomUUID();

/** The same picture in two layers is written once. */
const written = new WeakMap<LinkedFile[], Map<Picture, string>>();
export function nestedToPsd(
  s: Extract<LayerSource, { kind: "picture" }>,
  layer: PixelLayer,
  files: LinkedFile[],
  write: (p: Picture) => Uint8Array,
): PsdLayer {
  const { width, height } = s.picture;
  const m = wholeMatrix(layer, s);
  const transform = cornersOf({ x: 0, y: 0, width, height }).flatMap((p) => {
    const q = onMatrix(m, p);
    return [q.x, q.y];
  });
  const known = written.get(files) ?? new Map<Picture, string>();
  written.set(files, known);
  let id = known.get(s.picture);
  if (!id) {
    id = guid();
    known.set(s.picture, id);
    files.push({
      id,
      name: `${layer.name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "Picture"}.psd`,
      type: "8BPB",
      data: write(s.picture),
    });
  }
  return {
    placedLayer: {
      id,
      placed: guid(),
      type: "raster",
      transform,
      width,
      height,
      resolution: { units: "Density", value: 72 },
    },
  };
}
