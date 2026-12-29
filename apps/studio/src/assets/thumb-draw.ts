/** Draws the small picture of a file. Loaded when the first one is needed. */
import {
  type Asset,
  type AudioAsset,
  commit,
  createComposition,
  createDocument,
  type FontAsset,
  type MeshAsset,
  type ModelAsset,
  type Operation,
  type RuneDocument,
  type VideoAsset,
} from "@rune/document";
import { pack } from "../platform/web-canvas.ts";
import { phash } from "../stock/fit/phash.ts";
import { coloursOf } from "./colours.ts";
import { SIDE, type StoredAsset, type Thumb, VERSION } from "./thumbs.ts";

const NONE: Thumb = { v: VERSION, as: "none" };

function fit(width: number, height: number, side = SIDE) {
  const k = Math.min(1, side / Math.max(width, height, 1));
  return [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))] as const;
}

function surface(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext("2d", { willReadFrequently: true });
  if (!g) throw new Error("No 2d context");
  g.imageSmoothingQuality = "high";
  return { canvas, g };
}

async function finish(canvas: OffscreenCanvas, as: "picture" | "ink"): Promise<Thumb> {
  const blob = await pack(canvas, "image/webp", as === "ink" ? 0.9 : 0.8);
  const thumb: Thumb = { v: VERSION, as, mime: blob.type, bytes: await blob.arrayBuffer() };
  if (as === "ink") return thumb;
  const [w, h] = fit(canvas.width, canvas.height, 64);
  const small = surface(w, h);
  small.g.drawImage(canvas, 0, 0, w, h);
  const pixels = small.g.getImageData(0, 0, w, h);
  const hash = phash(pixels);
  return { ...thumb, colours: coloursOf(pixels.data), ...(hash && { hash }) };
}

async function picture(file: Blob, size: { width: number; height: number }): Promise<Thumb> {
  const [width, height] = fit(size.width, size.height);
  // Made small while it is read, so that a photo of 50 megapixels is never held whole twice.
  const bitmap = await createImageBitmap(file, {
    resizeWidth: width,
    resizeHeight: height,
    resizeQuality: "medium",
  }).catch(() => createImageBitmap(file));
  const { canvas, g } = surface(width, height);
  g.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return finish(canvas, "picture");
}

const until = (target: EventTarget, name: string, patience = 15_000) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No ${name}`)), patience);
    const end = (work: () => void) => () => {
      clearTimeout(timer);
      work();
    };
    target.addEventListener(name, end(resolve), { once: true });
    target.addEventListener(
      "error",
      end(() => reject(new Error("Not playable"))),
      { once: true },
    );
  });

/** A moment a little way in: the first picture is often black. */
async function film(file: Blob, asset: VideoAsset): Promise<Thumb> {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const url = URL.createObjectURL(file);
  try {
    const loaded = until(video, "loadeddata");
    video.src = url;
    await loaded;
    const sought = until(video, "seeked");
    video.currentTime = Math.min(asset.storage.duration * 0.2, 3);
    await sought;
    const [width, height] = fit(video.videoWidth, video.videoHeight);
    const { canvas, g } = surface(width, height);
    g.drawImage(video, 0, 0, width, height);
    return await finish(canvas, "picture");
  } catch {
    // The film may still play in the composition, which reads more kinds of file than a page does.
    return stillOf(asset);
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

/** A composition that holds only this. */
function stage(asset: Asset, layers: (doc: RuneDocument, id: string) => Operation[]) {
  const doc = createDocument({ name: "Thumb" });
  const comp = createComposition({ width: SIDE, height: 240, duration: 1, background: "#8b918e" });
  const base = { ...doc, compositions: { [comp.id]: comp } } as RuneDocument;
  const result = commit(base, layers(base, comp.id), { actor: "user" });
  if (!result.ok) throw new Error(`${asset.kind}: ${result.error.message}`);
  return result.doc;
}

/** Drawn by the renderer of the film editor. Without a graphics chip there is none. */
async function rendered(doc: RuneDocument): Promise<Thumb> {
  const { drawStill } = await import("../features/projects/film-stills.ts");
  const target = document.createElement("canvas");
  await drawStill(doc, target, SIDE, () => true);
  const { canvas, g } = surface(target.width, target.height);
  g.drawImage(target, 0, 0);
  return finish(canvas, "picture");
}

async function stillOf(asset: VideoAsset): Promise<Thumb> {
  const { createLayer } = await import("@rune/document");
  try {
    const doc = stage(asset, (base, id) => {
      const comp = base.compositions?.[id];
      if (!comp) return [];
      const k = Math.min(comp.width / asset.storage.width, comp.height / asset.storage.height);
      const layer = createLayer(comp, "video", {
        props: { assetId: asset.id } as never,
        transform: { scale: { v: [k, k] } },
      });
      return [
        { type: "asset.add", params: { asset } },
        { type: "layer.add", params: { compositionId: id, layers: [layer] } },
      ];
    });
    return await rendered(doc);
  } catch {
    return NONE;
  }
}

async function solid(file: Blob, asset: ModelAsset | MeshAsset): Promise<Thumb> {
  const { newSceneLayer } = await import("../composition/scene/build.ts");
  let size: [number, number, number] = [1, 1, 1];
  if (asset.kind === "mesh") {
    const { bounds, readMesh } = await import("@rune/mesh");
    const { min, max } = bounds(readMesh(new Uint8Array(await file.arrayBuffer())));
    size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  }
  const doc = stage(asset, (base, id) => {
    const comp = base.compositions?.[id];
    if (!comp) return [];
    const content =
      asset.kind === "mesh"
        ? ({ type: "mesh", asset, size, materials: ["Surface"] } as const)
        : ({ type: "model", asset } as const);
    return newSceneLayer(base, comp, content).ops;
  });
  return rendered(doc);
}

/** How loud it is from beginning to end. */
async function sound(asset: AudioAsset): Promise<Thumb> {
  const [{ loadEngine }, { renderAssets }] = await Promise.all([
    import("../composition/engine.ts"),
    import("../composition/assets.ts"),
  ]);
  const engine = await loadEngine();
  const doc = { ...createDocument({ name: "Thumb" }), assets: { [asset.id]: asset } };
  const peaks = await engine.peaks(
    doc,
    asset.id,
    renderAssets(() => doc),
  );
  const columns = 64;
  const heights = engine.peakColumns(peaks, 0, asset.storage.duration, columns);
  const loudest = Math.max(0.05, ...heights.map(Math.abs));
  const { canvas, g } = surface(SIDE, 160);
  const step = SIDE / columns;
  for (let i = 0; i < columns; i++) {
    const top = ((heights[i * 2 + 1] as number) / loudest) * 68;
    const bottom = ((heights[i * 2] as number) / loudest) * 68;
    const height = Math.max(3, top - bottom);
    g.beginPath();
    g.roundRect(i * step + 1, 80 - Math.max(1.5, top), step - 2, height, 1.5);
    g.fill();
  }
  return finish(canvas, "ink");
}

let faces = 0;
async function font(file: Blob, asset: FontAsset): Promise<Thumb> {
  const family = `rune-thumb-${++faces}`;
  const face = new FontFace(family, await file.arrayBuffer());
  try {
    await face.load();
  } catch {
    return NONE;
  }
  document.fonts.add(face);
  try {
    // Not every canvas away from the page knows the fonts of the page.
    const canvas = document.createElement("canvas");
    canvas.width = SIDE;
    canvas.height = 240;
    const g = canvas.getContext("2d");
    if (!g) return NONE;
    // Fonts of signs and of other writings have no "Ag" of their own.
    const latin = !asset.widths || asset.widths.some((w) => w > 0);
    const text = latin ? "Ag" : asset.name.slice(0, 2);
    g.font = `140px "${family}"`;
    const box = g.measureText(text);
    const high = box.actualBoundingBoxAscent + box.actualBoundingBoxDescent;
    const wide = box.actualBoundingBoxLeft + box.actualBoundingBoxRight;
    const k = Math.min(1.4, 270 / Math.max(1, wide), 170 / Math.max(1, high));
    g.font = `${140 * k}px "${family}"`;
    g.fillText(
      text,
      SIDE / 2 - ((box.actualBoundingBoxRight - box.actualBoundingBoxLeft) * k) / 2,
      120 + ((box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) * k) / 2,
    );
    const out = surface(SIDE, 240);
    out.g.drawImage(canvas, 0, 0);
    return finish(out.canvas, "ink");
  } finally {
    document.fonts.delete(face);
  }
}

const half = (h: number) => {
  const [e, f] = [(h >> 10) & 31, h & 1023];
  const v = e === 0 ? f * 2 ** -24 : e === 31 ? 65504 : (1 + f / 1024) * 2 ** (e - 15);
  return h & 0x8000 ? -v : v;
};

/** The light all round, unrolled, brought to what a screen can show. */
async function light(file: Blob): Promise<Thumb> {
  const { readLight } = await import("@rune/render/scene-files");
  const {
    read,
    bottomUp,
    width: w,
    height: h,
  } = readLight(new Uint8Array(await file.arrayBuffer()));
  const data = read.data as Uint16Array | Float32Array;
  const channels = Math.round(data.length / (w * h));
  const value = data instanceof Uint16Array ? half : (v: number) => v;
  const [width, height] = fit(w, h);
  const { canvas, g } = surface(width, height);
  const out = g.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(((y + 0.5) * h) / height);
    for (let x = 0; x < width; x++) {
      const at =
        ((bottomUp ? h - 1 - row : row) * w + Math.floor(((x + 0.5) * w) / width)) * channels;
      const to = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = Math.max(0, value(data[at + (channels < 3 ? 0 : c)] as number));
        // Lamps stay lamps without burning out everything around them.
        out.data[to + c] = 285 * (v / (v + 0.7)) ** (1 / 2.2);
      }
      out.data[to + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  return finish(canvas, "picture");
}

/** Sky, skin, leaves and shade as they come out of the look. */
async function look(file: Blob): Promise<Thumb> {
  const { lookAt, readCube } = await (await import("../composition/engine.ts")).loadEngine();
  const lut = readCube(await file.text());
  const [width, height] = [SIDE, 200];
  const { canvas, g } = surface(width, height);
  const ramp = g.createLinearGradient(0, 0, width, 0);
  for (const [i, c] of ["#1b1d24", "#6b4a3a", "#d9a06b", "#4c7a3d", "#6fa8dc", "#ededed"].entries())
    ramp.addColorStop(i / 5, c);
  g.fillStyle = ramp;
  g.fillRect(0, 0, width, height);
  const shade = g.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, "rgb(255 255 255 / 0.35)");
  shade.addColorStop(0.45, "rgb(255 255 255 / 0)");
  shade.addColorStop(0.55, "rgb(0 0 0 / 0)");
  shade.addColorStop(1, "rgb(0 0 0 / 0.6)");
  g.fillStyle = shade;
  g.fillRect(0, 0, width, height);
  const image = g.getImageData(0, 0, width, height);
  for (let i = 0; i < image.data.length; i += 4) {
    const c = [0, 1, 2].map((n) => (image.data[i + n] as number) / 255) as [number, number, number];
    const next = lookAt(lut, c);
    for (let n = 0; n < 3; n++) image.data[i + n] = Math.round((next[n] as number) * 255);
  }
  g.putImageData(image, 0, 0);
  return finish(canvas, "picture");
}

/** Never throws for a file that cannot be shown: it then has none, and is not tried again. */
export async function drawThumb(asset: StoredAsset, file: Blob): Promise<Thumb> {
  try {
    switch (asset.kind) {
      case "image":
        return await picture(file, asset.storage);
      case "video":
        return await film(file, asset);
      case "audio":
        return await sound(asset);
      case "model":
      case "mesh":
        return await solid(file, asset);
      case "font":
        return await font(file, asset);
      case "environment":
        return await light(file);
      case "look":
        return await look(file);
    }
  } catch (error) {
    console.warn("No thumbnail", asset.kind, error);
    return NONE;
  }
}
