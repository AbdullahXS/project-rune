/** Opens and saves layered Photoshop files, and says plainly what could not be kept as it was. */
import {
  initializeCanvas,
  type LinkedFile,
  type Psd,
  type Layer as PsdLayer,
  readPsd as read,
  writePsd as write,
} from "ag-psd";
import { ADJUST_NAMES, hexToRgb, toDisplay, toHex } from "./adjust.ts";
import { LayerReader, renderCpu, renderFine } from "./compose.ts";
import { checkSize, hasFine, NESTED_DEEP, Refusal } from "./editor.ts";
import { isEffect } from "./filters/effect-types.ts";
import {
  between,
  betweenFine,
  type Convert,
  converter,
  converterFine,
  isWide,
  readProfile,
  type Space,
} from "./icc.ts";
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
import { effectsFromPsd, effectsToPsd } from "./psd-effects.ts";

export { attach, type Waiting } from "./psd-nested.ts";

import { attach, isBent, linkedOf, nestedToPsd, type Waiting } from "./psd-nested.ts";
import { textFromPsd, textToPsd } from "./psd-text.ts";
import { sourceOf } from "./source.ts";
import {
  contentBounds,
  fromPixels,
  fromPixels16,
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

/** Filters that are written into the pixels end what these were made from. */
const plainOnly = (l: PixelLayer) => !l.filters.some((f) => f.on && !isEffect(f));
const isRich = (t: NonNullable<PsdLayer["text"]>) =>
  new Set(t.styleRuns?.map((r) => JSON.stringify(r.style))).size > 1;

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
  /** What its pixels mean now. */
  space: Space;
  picture: Picture;
  active: string;
  notes: string[];
  /** The same as `notes`, told apart, with the layers each concerns. */
  changes: PsdChange[];
  /** What came across as it was. */
  kept: string[];
  /** Pictures inside it that are no Photoshop files, to be unpacked by whoever can. */
  waiting: Waiting[];
}

/** Its layers for the photo editor, in the colours it works in. */
export function readPsd(file: Uint8Array, space: Space = "srgb"): OpenedPsd {
  const { psd: _, ids: _ids, toScreen: _to, ...opened } = openPsd(file, space);
  return opened;
}

/**
 * The same, with the file's own description of its layers, whose pixels are taken out of it.
 * "keep" takes Display P3 when the file has colours that sRGB has not.
 */
export function openPsd(
  file: Uint8Array,
  wanted: Space | "keep" = "keep",
  /** How deep this file lies in others. */
  deep = 0,
): OpenedPsd & {
  psd: Psd;
  ids: ReadonlyMap<PsdLayer, string>;
  /** For plain colours of the file, which a page writes in sRGB. */
  toScreen: Convert | null;
} {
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
      skipLinkedFilesData: deep >= NESTED_DEEP,
      imageResourcesWhitelist: ["iccProfile", "globalAngle"] as ("iccProfile" | "globalAngle")[],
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
  // 16 bits stay in the layers; 32 are more than a screen or paper has.
  if (psd.bitsPerChannel === 32) note("32 bits per channel became 8", "");
  if (psd.colorMode !== undefined && psd.colorMode !== 3) note("Colours were changed to RGB", "");

  const icc = psd.imageResources?.iccProfile;
  const profile = icc && (psd.colorMode ?? 3) === 3 ? readProfile(icc) : null;
  const space = wanted !== "keep" ? wanted : profile && isWide(profile) ? "display-p3" : "srgb";
  // Without a profile the numbers are sRGB, as they always were.
  const convert = profile ? converter(profile, space) : between("srgb", space);
  const convertFine = profile ? converterFine(profile, space) : betweenFine("srgb", space);
  if (convert && profile) {
    note(`Colours of ${profile.name} became ${space === "srgb" ? "sRGB" : "Display P3"}`, "");
  }

  const toScreen = profile && converter(profile, "srgb");
  const toSrgb = (color: string) => {
    if (!toScreen) return color;
    const px = Uint8ClampedArray.from([...hexToRgb(color).map((v) => v * 255), 255]);
    toScreen(px);
    return toHex(px);
  };

  const layers: Record<string, Layer> = {};
  const ids = new Map<PsdLayer, string>();
  const waiting: Waiting[] = [];
  /** The same file is often placed many times. */
  const insides = new Map<Uint8Array, OpenedPsd | null>();
  const open = (data: Uint8Array): OpenedPsd | null => {
    const held = insides.get(data);
    if (held !== undefined) return held;
    let made: OpenedPsd | null = null;
    const isPsd = data.byteLength > 26 && String.fromCharCode(...data.subarray(0, 4)) === "8BPS";
    if (isPsd && deep + 1 < NESTED_DEEP) {
      try {
        made = openPsd(data, space, deep + 1);
        inner += Object.keys(made.picture.layers).length;
        if (inner > MAX_LAYERS) throw new Refusal("This file has more than 1000 layers.");
        if (made.waiting.length) note("Pictures inside smart objects became pixels", "");
      } catch (error) {
        if (inner > MAX_LAYERS) throw error;
        // One that is damaged leaves its picture, which the file around it has.
      }
    }
    insides.set(data, made);
    return made;
  };
  let inner = 0;
  const surfaceOf = (px: Pixels, x: number, y: number) => {
    const at = { x, y, width: px.width, height: px.height };
    if (px.data instanceof Uint16Array) {
      convertFine?.(px.data);
      return fromPixels16(px.data, at);
    }
    const data = bytes(px);
    convert?.(data);
    return fromPixels(data, at, 4);
  };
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
        layer = pixelLayer(name, px && surfaceOf(px, from.left ?? 0, from.top ?? 0));
        delete from.imageData;
      }
      const blend = fromBlend(from.blendMode);
      layer.blend = blend === "pass-through" ? "normal" : blend;
      if (from.text && layer.kind === "pixels") {
        const source = textFromPsd(from.text, toSrgb, layer);
        if (source) layer.source = source;
        else note("Text became pixels", name, layer.id);
        if (source && isRich(from.text))
          note("Text with several styles gets the first one when it is changed", name, layer.id);
      } else if (from.placedLayer && layer.kind === "pixels") {
        const linked = linkedOf(psd, from.placedLayer);
        const inside = linked && open(linked.data);
        const { filter, warp } = from.placedLayer;
        let kept = false;
        if (inside) kept = attach(layer, from.placedLayer, inside.picture, inside.active);
        else if (linked) {
          waiting.push({ layerId: layer.id, placed: from.placedLayer, file: linked.data });
          kept = true;
        }
        if (!kept) note("Smart objects became pixels", name, layer.id);
        else if (filter || isBent(warp))
          note("Filters or bends of a smart object are lost when it is changed", name, layer.id);
      } else if (from.vectorFill || from.vectorStroke) note("Shapes became pixels", name, layer.id);
    }
    if (from.effects && layer.kind === "pixels") {
      const found = effectsFromPsd(from.effects, psd.imageResources?.globalAngle, toSrgb);
      layer.filters = found.effects;
      if (found.dropped) note("Some layer effects were left out", name, layer.id, true);
      if (found.changed)
        note("Layer effects were kept, but may look a little different", name, layer.id);
    } else if (from.effects && !from.effects.disabled) {
      note("Layer effects were left out", name, layer.id, true);
    }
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
    ids.set(from, layer.id);
    return [layer.id];
  };
  const { width, height } = psd;
  let root = (psd.children ?? []).flatMap(add);
  if (!root.length) {
    const flat = pixelLayer("Background", psd.imageData && surfaceOf(psd.imageData, 0, 0));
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
  delete psd.imageData;
  return {
    psd,
    ids,
    toScreen,
    space,
    waiting,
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
  /** The profile that says what the pixels mean. Absent: sRGB. */
  profile?: Uint8Array,
): { bytes: Uint8Array; notes: string[] } {
  const frame = { x: 0, y: 0, width: p.width, height: p.height };
  const notes: string[] = [];
  const fine = hasFine(p);
  const deep = fine ? 2 : 1;
  let held = p.width * p.height * 4 * deep;
  const keep = (n: number) => {
    held += n;
    if (held > MEMORY) throw new Refusal("These layers are too large for one Photoshop file.");
  };
  let done = 0;
  const all = Object.keys(p.layers).length + 1;
  const pixelsOf = (l: PixelLayer) => {
    const plain = l.filters.filter((f) => !isEffect(f));
    const filtered = plain.some((f) => f.on);
    if (filtered) notes.push(`The filters of “${l.name}” became part of its pixels.`);
    const box = filtered ? frame : shift(contentBounds(l.surface), l.x, l.y);
    if (isEmpty(box)) return {};
    keep(box.width * box.height * 4 * deep);
    const shown = { ...l, filters: plain };
    const data = fine
      ? Uint16Array.from(reader.floats(shown, 0, box), (v) =>
          Math.max(0, Math.min(65535, v * 65535 + 0.5)),
        )
      : filtered
        ? reader.pixels(shown, 0, box)
        : readRect(l.surface, shift(box, -l.x, -l.y));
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
  const into = between("srgb", reader.space);
  const inFile = (color: string) => {
    const px = Uint8ClampedArray.from([...hexToRgb(color).map((v) => v * 255), 255]);
    into?.(px);
    return toHex(px);
  };
  const linked: LinkedFile[] = [];
  const inside = (picture: Picture, space: Space): Uint8Array => {
    const made = writePsd(picture, new LayerReader(() => picture, space), undefined, profile);
    keep(made.bytes.byteLength);
    for (const n of made.notes) if (!notes.includes(n)) notes.push(n);
    return made.bytes;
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
      if (l.kind === "pixels") {
        const own = l.filters.filter(isEffect);
        if (own.filter((f) => f.type === "glow").length > 1)
          notes.push(`Only one glow of “${l.name}” was saved: Photoshop has one for each layer.`);
        const effects = effectsToPsd(own, inFile);
        const source = plainOnly(l) ? sourceOf(l) : null;
        const from: PsdLayer =
          source?.kind === "text"
            ? { text: textToPsd(source, l, inFile) }
            : source?.kind === "picture"
              ? nestedToPsd(source, l, linked, (p) => inside(p, reader.space))
              : {};
        return [{ ...base, ...pixelsOf(l), ...from, ...(effects && { effects }) }];
      }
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
  const flat = new (fine ? Uint16Array : Uint8ClampedArray)(p.width * p.height * 4);
  for (let y = 0; y < p.height; y += 256) {
    const rect = { ...frame, y, height: Math.min(256, p.height - y) };
    flat.set(fine ? renderFine(p, reader, rect) : renderCpu(p, reader, rect, 0), y * p.width * 4);
  }
  const buffer = write(
    {
      width: p.width,
      height: p.height,
      ...(fine && { bitsPerChannel: 16 }),
      children,
      imageData: { data: flat, width: p.width, height: p.height },
      ...(linked.length > 0 && { linkedFiles: linked }),
      ...(profile && { imageResources: { iccProfile: profile } }),
    },
    { noBackground: true, generateThumbnail: false },
  );
  return { bytes: new Uint8Array(buffer), notes };
}
