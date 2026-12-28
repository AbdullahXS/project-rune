/** Opens and saves layered Photoshop files, and says plainly what could not be kept as it was. */
import {
  initializeCanvas,
  type Psd,
  type Layer as PsdLayer,
  readPsd as read,
  writePsd as write,
} from "ag-psd";
import { ADJUST_NAMES, toDisplay } from "./adjust.ts";
import { type LayerReader, renderCpu } from "./compose.ts";
import { checkSize, Refusal } from "./editor.ts";
import {
  adjustLayer,
  type BlendMode,
  groupLayer,
  type Layer,
  type Mask,
  type Picture,
  type PixelLayer,
  picture,
  pixelLayer,
} from "./model.ts";
import { fromPsd, toPsd } from "./psd-adjust.ts";
import {
  contentBounds,
  fromPixels,
  intersect,
  isEmpty,
  type Rect,
  readRect,
  shift,
} from "./surface.ts";

// Pixels stay plain arrays: a canvas would change the colour of half-clear ones.
initializeCanvas(
  () => {
    throw new Error("No canvas is needed here");
  },
  (width, height) =>
    ({ width, height, data: new Uint8ClampedArray(width * height * 4) }) as ImageData,
);

const MEMORY = 1200 * 1024 * 1024;
const MAX_LAYERS = 1000;
type PsdBlend = NonNullable<PsdLayer["blendMode"]>;
const toBlend = (b: BlendMode | "pass-through"): PsdBlend =>
  (b === "add" ? "linear dodge" : b.replaceAll("-", " ")) as PsdBlend;
const fromBlend = (b: PsdBlend | undefined): BlendMode | "pass-through" =>
  (b === "linear dodge" ? "add" : (b ?? "normal").replaceAll(" ", "-")) as BlendMode;

type Pixels = NonNullable<PsdLayer["imageData"]>;
/** Files with 16 or 32 bits a channel become 8. */
function bytes({ data }: Pixels): Uint8ClampedArray {
  if (data instanceof Uint8ClampedArray) return data;
  if (data instanceof Uint8Array) {
    return new Uint8ClampedArray(data.buffer as ArrayBuffer, data.byteOffset, data.length);
  }
  const out = new Uint8ClampedArray(data.length);
  if (data instanceof Uint16Array) {
    for (let i = 0; i < out.length; i++) out[i] = (data[i] as number) / 257;
  } else {
    // 32-bit files hold linear light, but plain opacity.
    for (let i = 0; i < out.length; i++) {
      const v = data[i] as number;
      out[i] = ((i & 3) === 3 ? v : toDisplay(Math.max(0, v))) * 255;
    }
  }
  return out;
}

export interface PsdChange {
  kind: "changed" | "dropped";
  text: string;
  /** The layers it concerns that are in the picture. */
  layerIds: string[];
}

export interface OpenedPsd {
  picture: Picture;
  active: string;
  notes: string[];
  /** The same as `notes`, told apart, with the layers each concerns. */
  changes: PsdChange[];
  /** What came across as it was. */
  kept: string[];
}

export function readPsd(file: Uint8Array): OpenedPsd {
  const head = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.byteLength < 26 || head.getUint32(0) !== 0x38425053) {
    throw new Refusal("This is not a Photoshop file.");
  }
  // Before anything is unpacked.
  checkSize(head.getUint32(18), head.getUint32(14));
  let psd: Psd;
  try {
    const options = {
      useImageData: true,
      skipThumbnail: true,
      skipLinkedFilesData: true,
      imageResourcesWhitelist: [],
      totalMemoryLimit: MEMORY,
    };
    psd = read(file, { ...options, skipCompositeImageData: true });
    if (!psd.children?.length) psd = read(file, options);
  } catch (error) {
    const about = error instanceof Error ? error.message : "";
    if (/memory/i.test(about)) throw new Refusal("This file has more layers than fit into memory.");
    if (/not supported|color mode/i.test(about))
      throw new Refusal(
        "This file uses a colour mode that cannot be opened. Save it as RGB first.",
      );
    throw new Refusal("This Photoshop file could not be read. It may be damaged.");
  }

  const notes = new Map<string, { names: string[]; ids: string[]; dropped: boolean }>();
  const note = (what: string, layer: string, id?: string, dropped = false) => {
    const found = notes.get(what) ?? { names: [], ids: [], dropped };
    found.names.push(layer);
    if (id) found.ids.push(id);
    notes.set(what, found);
  };
  if (psd.bitsPerChannel && psd.bitsPerChannel > 8) {
    note(`${psd.bitsPerChannel} bits per channel became 8`, "");
  }
  if (psd.colorMode !== undefined && psd.colorMode !== 3) note("Colours were changed to RGB", "");

  const layers: Record<string, Layer> = {};
  let count = 0;
  const add = (from: PsdLayer): string[] => {
    if (++count > MAX_LAYERS) throw new Refusal("This file has more than 1000 layers.");
    const name = (from.name ?? "").slice(0, 120) || "Layer";
    let layer: Layer;
    if (from.children) {
      layer = groupLayer(name, from.children.flatMap(add));
      layer.blend = fromBlend(from.blendMode ?? "pass through");
    } else {
      const adjust = from.adjustment && fromPsd(from.adjustment);
      if (from.adjustment && !adjust) {
        note("Left out, there is nothing like it here", name, undefined, true);
        return [];
      }
      if (adjust) {
        layer = adjustLayer(name, adjust);
        if (["brightness", "vibrance", "hue", "mono", "selective"].includes(adjust.type))
          note("Kept as an adjustment, but may look a little different", name, layer.id);
      } else {
        const px = from.imageData;
        layer = pixelLayer(
          name,
          px &&
            fromPixels(
              bytes(px),
              { x: from.left ?? 0, y: from.top ?? 0, width: px.width, height: px.height },
              4,
            ),
        );
        delete from.imageData;
      }
      const blend = fromBlend(from.blendMode);
      layer.blend = blend === "pass-through" ? "normal" : blend;
      if (from.text) note("Text became pixels", name, layer.id);
      else if (from.placedLayer) note("Smart objects became pixels", name, layer.id);
      else if (from.vectorFill || from.vectorStroke) note("Shapes became pixels", name, layer.id);
    }
    if (from.effects && !from.effects.disabled)
      note("Layer effects were left out", name, layer.id, true);
    if (from.vectorMask && !from.mask?.imageData)
      note("Vector masks were left out", name, layer.id, true);
    const m = from.mask;
    if (m?.imageData) {
      const rgba = bytes(m.imageData);
      const px = new Uint8ClampedArray(rgba.length / 4);
      for (let i = 0; i < px.length; i++) px[i] = rgba[i * 4] as number;
      const moved = m.positionRelativeToLayer;
      const at: Rect = {
        x: (m.left ?? 0) + (moved ? (from.left ?? 0) : 0),
        y: (m.top ?? 0) + (moved ? (from.top ?? 0) : 0),
        width: m.imageData.width,
        height: m.imageData.height,
      };
      layer.mask = maskOf(px, at, m.defaultColor ? 255 : 0, !m.disabled);
      delete m.imageData;
      if (m.userMaskFeather) note("The softness of a mask was left out", name, layer.id, true);
    } else if (m && !from.vectorMask && m.defaultColor === 0 && !m.disabled) {
      layer.mask = { surface: { channels: 1, fill: 0, tiles: new Map() }, x: 0, y: 0, on: true };
    }
    layer.visible = !from.hidden;
    layer.opacity = Math.max(0, Math.min(1, from.opacity ?? 1));
    layer.clipped = Boolean(from.clipping);
    layers[layer.id] = layer;
    return [layer.id];
  };
  const { width, height } = psd;
  let root = (psd.children ?? []).flatMap(add);
  if (!root.length) {
    const flat = pixelLayer(
      "Background",
      psd.imageData && fromPixels(bytes(psd.imageData), { x: 0, y: 0, width, height }, 4),
    );
    layers[flat.id] = flat;
    root = [flat.id];
  }
  const changes = [...notes].map(([what, { names, ids, dropped }]): PsdChange => {
    const some = names.filter(Boolean);
    const shown = some.slice(0, 5).join(", ");
    const more = some.length > 5 ? ` and ${some.length - 5} more` : "";
    return {
      kind: dropped ? "dropped" : "changed",
      text: some.length ? `${what}: ${shown}${more}.` : `${what}.`,
      layerIds: ids,
    };
  });
  const all = Object.values(layers);
  const tally = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? "" : "s"}`] : []);
  return {
    picture: { ...picture(width, height), layers, root },
    active: root.at(-1) as string,
    notes: changes.map((c) => c.text),
    changes,
    kept: [
      `${width} × ${height} pixels`,
      ...tally(all.filter((l) => l.kind === "pixels").length, "picture layer"),
      ...tally(all.filter((l) => l.kind === "adjust").length, "adjustment layer"),
      ...tally(all.filter((l) => l.kind === "group").length, "group"),
      ...tally(all.filter((l) => l.mask).length, "mask"),
    ],
  };
}

/** A mask that is white outside its pixels keeps the tiles whole where they are only partly given. */
function maskOf(px: Uint8ClampedArray, at: Rect, fill: 0 | 255, on: boolean): Mask {
  if (!fill) return { surface: fromPixels(px, at, 1), x: 0, y: 0, on };
  const flipped = fromPixels(
    px.map((v) => 255 - v),
    at,
    1,
  );
  const tiles = new Map(
    [...flipped.tiles].map(([key, tile]) => [key, tile.map((v) => 255 - v)] as const),
  );
  return { surface: { channels: 1, fill: 255, tiles }, x: 0, y: 0, on };
}

export function writePsd(
  p: Picture,
  reader: LayerReader,
  progress: (share: number) => void = () => {},
): { bytes: Uint8Array; notes: string[] } {
  const frame = { x: 0, y: 0, width: p.width, height: p.height };
  const notes: string[] = [];
  let held = p.width * p.height * 4;
  const keep = (n: number) => {
    held += n;
    if (held > MEMORY) throw new Refusal("These layers are too large for one Photoshop file.");
  };
  let done = 0;
  const all = Object.keys(p.layers).length + 1;
  const pixelsOf = (l: PixelLayer) => {
    const filtered = l.filters.some((f) => f.on);
    if (filtered) notes.push(`The filters of “${l.name}” became part of its pixels.`);
    const box = filtered ? frame : shift(contentBounds(l.surface), l.x, l.y);
    if (isEmpty(box)) return {};
    keep(box.width * box.height * 4);
    const data = filtered ? reader.pixels(l, 0, box) : readRect(l.surface, shift(box, -l.x, -l.y));
    return {
      left: box.x,
      top: box.y,
      right: box.x + box.width,
      bottom: box.y + box.height,
      imageData: { data, width: box.width, height: box.height },
    };
  };
  const maskFor = (m: Mask): NonNullable<PsdLayer["mask"]> => {
    const box = m.surface.fill
      ? frame
      : intersect(shift(contentBounds(m.surface), m.x, m.y), frame);
    const defaultColor = m.surface.fill;
    if (isEmpty(box)) return { defaultColor, disabled: !m.on };
    keep(box.width * box.height * 4);
    const px = readRect(m.surface, shift(box, -m.x, -m.y));
    const data = new Uint8ClampedArray(px.length * 4).fill(255);
    for (let i = 0; i < px.length; i++) data.fill(px[i] as number, i * 4, i * 4 + 3);
    return {
      left: box.x,
      top: box.y,
      right: box.x + box.width,
      bottom: box.y + box.height,
      defaultColor,
      disabled: !m.on,
      imageData: { data, width: box.width, height: box.height },
    };
  };
  const list = (ids: readonly string[]): PsdLayer[] =>
    ids.flatMap((id): PsdLayer[] => {
      const l = p.layers[id] as Layer;
      const base: PsdLayer = {
        name: l.name,
        hidden: !l.visible,
        opacity: l.opacity,
        blendMode: toBlend(l.blend),
        clipping: l.clipped,
        ...(l.mask && { mask: maskFor(l.mask) }),
      };
      progress(++done / all);
      if (l.kind === "group") return [{ ...base, opened: true, children: list(l.children) }];
      if (l.kind === "pixels") return [{ ...base, ...pixelsOf(l) }];
      const adjustment = toPsd(l.adjust);
      if (!adjustment) {
        notes.push(`“${l.name}” was left out of the layers: Photoshop files cannot hold it.`);
        return [];
      }
      if (l.adjust.type === "balance") {
        notes.push(`${ADJUST_NAMES.balance} “${l.name}” was saved as curves.`);
      }
      return [{ ...base, adjustment }];
    });
  const children = list(p.root);
  const flat = new Uint8ClampedArray(p.width * p.height * 4);
  for (let y = 0; y < p.height; y += 256) {
    const rect = { ...frame, y, height: Math.min(256, p.height - y) };
    flat.set(renderCpu(p, reader, rect, 0), y * p.width * 4);
  }
  const buffer = write(
    {
      width: p.width,
      height: p.height,
      children,
      imageData: { data: flat, width: p.width, height: p.height },
    },
    { noBackground: true, generateThumbnail: false },
  );
  return { bytes: new Uint8Array(buffer), notes };
}
