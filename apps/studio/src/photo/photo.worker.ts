/** Holds the open picture. Everything heavy happens here, so the screen never waits for it. */
import {
  type Adjust,
  checkSize,
  Editor,
  hasFine,
  histogram,
  type Layer,
  LayerReader,
  openLayers,
  outline,
  type Picture,
  picture,
  pixelLayer,
  type Rect,
  Refusal,
  renderCpu,
  Shelf,
  type Space,
  type Surface,
  saveLayers,
  sourceOf,
  spaceOf,
  type Target,
  TILE,
  tileKey,
  tilesIn,
  wholeMatrix,
  writePng16,
} from "@rune/raster";
import type { PsdChange, Waiting } from "@rune/raster/psd";
import { isWideFile } from "../raw/wide.ts";
import { decode, encode, refine } from "./decode.ts";
import { openStore } from "./disk.ts";
import {
  COMMANDS,
  type Command,
  type FromWorker,
  type Jobs,
  type LayerInfo,
  type PhotoState,
  type ToWorker,
} from "./protocol.ts";
import { Screen } from "./screen.ts";
import { inSpace, workSpace } from "./space.ts";

const scope = self as unknown as {
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};
const say = (message: FromWorker, transfer: Transferable[] = []) =>
  scope.postMessage(message, transfer);

let editor: Editor | null = null;
/** The untouched picture, to compare with and to go back to. */
interface First {
  picture: Picture;
  reader: LayerReader;
  surface: Surface;
  type: string;
}
let first: First | null = null;
/** Pictures that wait while one inside them is open. */
const outer: { editor: Editor; id: string; first: First | null }[] = [];
let comparing = false;
let space: Space = "srgb";

const screen = new Screen(
  () => {
    if (comparing && first) return { ...first, live: false };
    return (
      editor && { picture: editor.shown, reader: editor.reader, live: editor.busy === "stroke" }
    );
  },
  () => {
    if (editor?.busy !== "stroke") later();
    say({ type: "settled" });
  },
);

// ── what the screen is told ──────────────────────────────────────────────────
function describe(e: Editor): PhotoState {
  const p = e.shown;
  const layers: LayerInfo[] = [];
  const list = (ids: readonly string[], parent: string | null, depth: number) => {
    for (const id of [...ids].reverse()) {
      const l = p.layers[id];
      if (!l) continue;
      layers.push({
        id,
        name: l.name,
        kind: l.kind,
        parent,
        depth,
        visible: l.visible,
        opacity: l.opacity,
        blend: l.blend,
        clipped: l.clipped,
        mask: l.mask && { on: l.mask.on },
        ...(l.kind === "adjust" && { adjust: light(l.adjust) }),
        ...(l.kind === "pixels" && { filters: l.filters }),
        ...(l.kind === "group" && { children: l.children.length }),
        ...madeFrom(l),
      });
      if (l.kind === "group") list(l.children, id, depth + 1);
    }
  };
  list(p.root, null, 0);
  return {
    width: p.width,
    height: p.height,
    layers,
    active: e.active,
    target: e.target,
    history: e.history,
    selected: p.selection !== null,
    busy: e.busy,
    bytes: e.bytes,
    drawnBy: screen.drawnBy,
    space,
    fine: hasFine(p),
    inside: outer.map((o) => o.editor.picture.layers[o.id]?.name ?? ""),
  };
}
function madeFrom(l: Layer): Pick<LayerInfo, "words" | "nested"> {
  const s = sourceOf(l);
  if (!s || l.kind !== "pixels") return {};
  if (s.kind === "picture") return { nested: { width: s.picture.width, height: s.picture.height } };
  return { words: { text: s.text, matrix: wholeMatrix(l, s), rough: Boolean(s.rough) } };
}
/** A lookup table is megabytes; the screen only needs its name and strength. */
const light = (a: Adjust): Adjust => (a.type === "lut" ? { ...a, table: "" } : a);

let told: unknown[] = [];
function tell(): void {
  if (!editor) return;
  const { labels, at } = editor.history;
  const now = [editor.shown, editor.active, editor.target, editor.busy, labels.length, at];
  if (now.every((v, i) => v === told[i])) return;
  const selection = (told[0] as Picture | undefined)?.selection;
  told = now;
  say({ type: "state", state: describe(editor) });
  if (selection !== editor.shown.selection) ants();
}

let antsFor: unknown[] = [];
function ants(): void {
  if (!editor) return;
  const { area, level } = screen.covers;
  const { selection } = editor.shown;
  const now = [selection, level, area.x, area.y, area.width, area.height];
  if (now.every((v, i) => v === antsFor[i])) return;
  antsFor = now;
  const edges =
    selection && area.width > 0
      ? outline(
          editor.reader.mips.read("selection", selection, 0, 0, level, area),
          area.width,
          area.height,
        )
      : new Int32Array();
  say({ type: "ants", edges, at: area, scale: 2 ** level }, [edges.buffer as ArrayBuffer]);
}

const THUMB = 72;
const drawn = new Map<string, unknown[]>();
function thumbs(e: Editor): void {
  const p = e.shown;
  let level = 0;
  while (Math.max(p.width, p.height) / 2 ** level > THUMB * 2) level++;
  const k = 2 ** level;
  const rect: Rect = { x: 0, y: 0, width: Math.ceil(p.width / k), height: Math.ceil(p.height / k) };
  const make = (id: string, of: Target, source: unknown[], read: () => Uint8ClampedArray) => {
    const key = `${id}/${of}`;
    if (drawn.get(key)?.every((v, i) => v === source[i])) return;
    drawn.set(key, source);
    const px = read();
    const rgba = of === "mask" ? new Uint8ClampedArray(px.length * 4) : px;
    if (of === "mask") {
      for (let i = 0; i < px.length; i++) {
        rgba.fill(px[i] as number, i * 4, i * 4 + 3);
        rgba[i * 4 + 3] = 255;
      }
    }
    const canvas = new OffscreenCanvas(rect.width, rect.height);
    canvas.getContext("2d", { colorSpace: space })?.putImageData(
      new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, rect.width, rect.height, {
        colorSpace: space,
      }),
      0,
      0,
    );
    const bitmap = canvas.transferToImageBitmap();
    say({ type: "thumb", id, of, picture: bitmap }, [bitmap]);
  };
  const size = `${p.width}:${p.height}`;
  for (const l of Object.values(p.layers)) {
    if (l.kind === "pixels") {
      make(l.id, "pixels", [l.surface, l.x, l.y, size], () =>
        e.reader.mips.read(l.id, l.surface, l.x, l.y, level, rect),
      );
    }
    if (l.mask) {
      const m = l.mask;
      make(l.id, "mask", [m.surface, m.x, m.y, size], () =>
        e.reader.mips.read(`${l.id}/mask`, m.surface, m.x, m.y, level, rect),
      );
    }
  }
  for (const key of drawn.keys()) if (!p.layers[key.split("/")[0] as string]) drawn.delete(key);
}

let counted: Picture | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Small pictures and the histogram follow once nothing has changed for a moment. */
function later(): void {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!editor || editor.busy) return;
    if (!screen.done) return later();
    ants();
    thumbs(editor);
    const p = editor.shown;
    if (counted === p) return;
    counted = p;
    let level = 0;
    while ((p.width * p.height) / 4 ** level > 160_000) level++;
    const k = 2 ** level;
    const all = { x: 0, y: 0, width: Math.ceil(p.width / k), height: Math.ceil(p.height / k) };
    say({ type: "histogram", histogram: histogram(editor.render(all, level)) });
  }, 120);
}

let reported = 0;
function progress(share: number): void {
  const now = performance.now();
  if (now - reported < 80 && share < 1) return;
  reported = now;
  say({ type: "progress", share });
}

// ── opening and saving ───────────────────────────────────────────────────────
function start(next: Editor): void {
  editor = next;
  told = [];
  drawn.clear();
  counted = null;
  next.onDirty = (rects) => screen.changed(rects);
  next.onProgress = progress;
  screen.changed(null);
}
/** One for all pictures of this visit; null: none here, or not asked for yet. */
let shelf: Shelf | null = null;
function edited(p: Picture, active?: string): Editor {
  const e = new Editor(p, active, undefined, undefined, space);
  e.shelf = shelf;
  const original = first?.surface;
  if (original) e.also = () => [original];
  return e;
}
function open(): Editor {
  if (!editor) throw new Refusal("No picture is open.");
  return editor;
}
/** Whether the picture is just the untouched one again. */
function untouched(p: Picture): boolean {
  if (!first || p.root.length !== 1) return false;
  const l = p.layers[p.root[0] as string];
  return Boolean(
    p.width === first.picture.width &&
      p.height === first.picture.height &&
      l?.kind === "pixels" &&
      l.visible &&
      l.opacity === 1 &&
      !l.x &&
      !l.y &&
      !l.mask &&
      !l.filters.length &&
      l.surface.tiles.size === first.surface.tiles.size &&
      [...l.surface.tiles].every(([key, tile]) => first?.surface.tiles.get(key) === tile),
  );
}
/** Fills the whole picture and lets nothing through, so whatever lies above it cannot either. */
const fills = (p: Picture, id: string): boolean => {
  const l = p.layers[id];
  if (l?.kind !== "pixels" || !l.visible || l.clipped || l.opacity < 1 || l.mask) return false;
  if (l.blend !== "normal" || l.filters.some((f) => f.on)) return false;
  for (const [tx, ty] of tilesIn({ x: -l.x, y: -l.y, width: p.width, height: p.height })) {
    const tile = l.surface.tiles.get(tileKey(tx, ty));
    if (!tile) return false;
    const right = Math.min(TILE, p.width - l.x - tx * TILE);
    const bottom = Math.min(TILE, p.height - l.y - ty * TILE);
    for (let y = Math.max(0, -l.y - ty * TILE); y < bottom; y++) {
      const row = y * TILE;
      for (let x = Math.max(0, -l.x - tx * TILE); x < right; x++) {
        if ((tile[(row + x) * 4 + 3] as number) < 255) return false;
      }
    }
  }
  return true;
};
const isClear = (p: Picture, reader: LayerReader): boolean => {
  if (p.root.some((id) => fills(p, id))) return false;
  for (let y = 0; y < p.height; y += 256) {
    const rect = { x: 0, y, width: p.width, height: Math.min(256, p.height - y) };
    const px = renderCpu(p, reader, rect, 0);
    for (let i = 3; i < px.length; i += 4) if ((px[i] as number) < 255) return true;
  }
  return false;
};
const LIMIT = 50 * 1024 * 1024;
const written = (e: Editor, type: string, quality: number) =>
  encode(e.picture.width, e.picture.height, (r) => e.render(r, 0), type, quality, space, progress);

const jobs: { [K in keyof Jobs]: (...args: Parameters<Jobs[K]>) => Promise<ReturnType<Jobs[K]>> } =
  {
    async open(original, layers, name) {
      const store = shelf ? null : await openStore();
      if (store) shelf = new Shelf(store);
      space = await workSpace(original, layers && { file: layers, space: await spaceOf(layers) });
      screen.holds(space);
      const { surface, width, height } = await decode(original, space);
      const base = pixelLayer(name.slice(0, 120) || "Picture", surface);
      const plain = picture(width, height, [base]);
      first = {
        picture: plain,
        reader: new LayerReader(() => plain, space),
        surface,
        type: original.type,
      };
      const kept = layers && (await openLayers(layers, surface));
      start(kept?.ok ? edited(kept.picture, kept.active) : edited(plain));
      return { message: kept && !kept.ok ? kept.message : null };
    },
    async refine(tiff) {
      const base = outer[0]?.first ?? first;
      if (!base) return false;
      const { width, height } = base.picture;
      const done = await refine(base.surface, tiff, { width, height });
      if (done) {
        for (const e of [editor, ...outer.map((o) => o.editor)]) {
          for (const id of Object.keys(e?.shown.layers ?? {})) e?.reader.stale(id);
        }
        told = [];
        screen.changed(null);
      }
      return done;
    },
    async placeFile(file, name) {
      const e = open();
      const { surface, width, height } = await decode(file, space);
      // It keeps its own pixels, so it can be made small and large again.
      e.addNested(
        name,
        picture(width, height, [pixelLayer(name.slice(0, 120) || "Picture", surface)]),
        Math.round((e.shown.width - width) / 2),
        Math.round((e.shown.height - height) / 2),
      );
      return undefined;
    },
    async openPsd(file) {
      const { readPsd } = await import("@rune/raster/psd");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { picture: made, active, changes, kept, waiting } = readPsd(bytes, space);
      checkSize(made.width, made.height);
      await unpackInside(made, waiting, changes);
      await nameFonts(made);
      open().replace("Open PSD", made, active);
      return { changes, kept };
    },
    async enter(id) {
      const e = open();
      const inner = e.nested(id);
      if (!inner) throw new Refusal("There is no picture inside this layer.");
      if (e.busy) throw new Refusal("Finish the transform first.");
      outer.push({ editor: e, id, first });
      const reader = new LayerReader(() => inner.picture, space);
      const [root] = inner.picture.root.map((r) => inner.picture.layers[r]);
      first = {
        picture: inner.picture,
        reader,
        surface:
          root?.kind === "pixels" ? root.surface : { channels: 4, fill: 0, tiles: new Map() },
        type: "",
      };
      start(edited(inner.picture, inner.active));
      return undefined;
    },
    async leave(keep) {
      const around = outer.pop();
      if (!around) return undefined;
      const inner = open();
      if (inner.busy) inner.undo();
      first = around.first;
      start(around.editor);
      if (keep && inner.history.at !== 0)
        around.editor.setNested(around.id, inner.picture, inner.active);
      return undefined;
    },
    async finish() {
      while (outer.length > 0) await jobs.leave(true);
      const e = open();
      const p = e.picture;
      if (untouched(p)) {
        return {
          untouched: true,
          file: new Blob(),
          layers: new Blob(),
          width: p.width,
          height: p.height,
          wide: space !== "srgb",
        };
      }
      const from = first?.type;
      // A photograph stays a photograph; anything with clear parts, or made without loss, stays exact.
      let file: Blob;
      if (from === "image/jpeg" && !isClear(p, e.reader))
        file = await written(e, "image/jpeg", 0.95);
      else {
        const packed = () => written(e, "image/webp", 0.95).catch(() => null);
        // Where the browser cannot write WebP, PNG loses nothing either; it is only larger.
        file = (from === "image/webp" && (await packed())) || (await written(e, "image/png", 0.95));
        if (file.size > LIMIT / 2) file = (await packed()) ?? file;
      }
      if (file.size > LIMIT)
        throw new Refusal("The finished picture is larger than 50 MB. Make it smaller first.");
      const layers = await saveLayers(p, e.active, first?.surface ?? null, space);
      return {
        untouched: false,
        file,
        layers,
        width: p.width,
        height: p.height,
        // As the file says itself, because that is what every other place goes by.
        wide: await isWideFile(file),
      };
    },
    async save(kind) {
      const e = open();
      if (kind === "png16") {
        const { width, height } = e.picture;
        const icc = space === "srgb" ? undefined : (await import("@rune/raw")).profile(space);
        const file = await writePng16(width, height, (r) => e.renderFine(r), icc, progress);
        return { file, notes: [] };
      }
      if (kind !== "psd") return { file: await written(e, kind, 0.95), notes: [] };
      const { writePsd } = await import("@rune/raster/psd");
      const { bytes, notes } = writePsd(
        e.picture,
        e.reader,
        progress,
        space === "srgb" ? undefined : (await import("@rune/raw")).profile(space),
      );
      return {
        file: new Blob([bytes as BlobPart], { type: "image/vnd.adobe.photoshop" }),
        notes,
      };
    },
    async startAgain() {
      if (first) open().replace("Start again", first.picture, first.picture.root[0] as string);
      return undefined;
    },
  };

/** Photographs inside smart objects. One that cannot be read leaves its layer as pixels. */
async function unpackInside(
  made: Picture,
  waiting: readonly Waiting[],
  changes: PsdChange[],
): Promise<void> {
  if (waiting.length === 0) return;
  const { attach } = await import("@rune/raster/psd");
  const known = new Map<Uint8Array, Picture | null>();
  const failed: string[] = [];
  let pixels = 0;
  for (const { layerId, placed, file } of waiting) {
    const layer = made.layers[layerId];
    if (layer?.kind !== "pixels") continue;
    let inner = known.get(file);
    if (inner === undefined) {
      inner = null;
      try {
        if (pixels > 200_000_000) throw new Refusal("Too much");
        const { surface, width, height } = await decode(new Blob([file as BlobPart]), space);
        pixels += width * height;
        inner = picture(width, height, [pixelLayer(layer.name, surface)]);
      } catch {
        // The layer has its pixels anyway.
      }
      known.set(file, inner);
    }
    if (!inner || !attach(layer, placed, inner, inner.root[0] as string)) failed.push(layerId);
  }
  if (failed.length > 0)
    changes.push({
      kind: "changed",
      text: `Smart objects became pixels: ${failed.map((id) => made.layers[id]?.name).join(", ")}.`,
      layerIds: failed,
    });
}
/** Files name a font with its style; here they are apart. */
async function nameFonts(made: Picture): Promise<void> {
  const { readFontName } = await import("@rune/import");
  const walk = (p: Picture): void => {
    for (const l of Object.values(p.layers)) {
      const s = sourceOf(l);
      if (s?.kind === "picture") walk(s.picture);
      if (s?.kind !== "text") continue;
      const { family, weight, italic } = readFontName(s.text.family);
      s.text = {
        ...s.text,
        family: family.slice(0, 200),
        weight: Math.max(weight, s.text.weight),
        italic: italic || s.text.italic,
      };
    }
  };
  walk(made);
}

// ── messages ─────────────────────────────────────────────────────────────────
const commands: ReadonlySet<string> = new Set(COMMANDS);
function command(e: Editor, name: Command, given: unknown[]): unknown {
  const args = inSpace(space, name, given);
  if (name === "setAdjust") {
    const [id, adjust] = args as [string, Adjust];
    const now = e.picture.layers[id];
    if (
      adjust.type === "lut" &&
      !adjust.table &&
      now?.kind === "adjust" &&
      now.adjust.type === "lut"
    )
      args[1] = { ...adjust, table: now.adjust.table };
  }
  const value = (e[name] as (...a: unknown[]) => unknown).apply(e, args);
  return name === "extent" || name === "placeStart" || name === "trace" || name === "colourAt"
    ? value
    : undefined;
}

const failed = (id: number, error: unknown) => {
  const refused = error instanceof Refusal;
  if (!refused) console.error(error);
  const message = error instanceof Error ? error.message : String(error);
  say({ type: "failed", id, message, refused });
};

scope.onmessage = ({ data }) => {
  switch (data.type) {
    case "screen":
      screen.attach(data.canvas);
      return;
    case "view":
      screen.show(data.view);
      if (screen.done) later();
      return;
    case "compare":
      comparing = data.on;
      screen.changed(null);
      return;
    case "call": {
      const { id, name, args } = data;
      if (!commands.has(name)) {
        jobs[name as keyof Jobs](...(args as never[] as [never, never, never]))
          .then((value) => {
            tell();
            say({ type: "done", id, value });
          })
          .catch((error) => failed(id, error));
        return;
      }
      try {
        const value = command(open(), name as Command, args);
        // During a stroke only pixels change.
        if (name !== "strokeMove") tell();
        say({ type: "done", id, value });
      } catch (error) {
        tell();
        failed(id, error);
      }
    }
  }
};
