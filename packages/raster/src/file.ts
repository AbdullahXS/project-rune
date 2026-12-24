/**
 * The file that keeps a picture's layers. Tiles equal to the original photograph are only named,
 * not stored, so a picture with adjustments alone takes a few kilobytes.
 *
 * Layout: eight letters, the length of the description, the description as JSON, then each stored
 * tile compressed on its own. Opened files are not trusted: every size is checked before anything
 * is unpacked.
 */
import { z } from "zod";
import { AdjustSchema } from "./adjust.ts";
import { MAX_PIXELS, MAX_SIDE } from "./editor.ts";
import { FilterSchema } from "./filters/index.ts";
import { BLEND_MODES, type Layer, type Picture } from "./model.ts";
import { type Channels, plainTile, type Surface, TILE, type Tile } from "./surface.ts";

const MAGIC = "RUNELAY1";
export const LAYERS_MIME = "application/vnd.rune.layers";
const MAX_HEADER = 64 * 1024 * 1024;
/** Unpacked pixels of one file. */
const MAX_BYTES = 1536 * 1024 * 1024;

const whole = z.number().int();
const SurfaceSchema = z.strictObject({
  channels: z.union([z.literal(1), z.literal(4)]),
  fill: z.union([z.literal(0), z.literal(255)]),
  /** Position and content by turns. Content: -1 the original's tile, below that an even value, else a stored tile. */
  tiles: z.array(whole.min(-257).max(2 ** 27)).max(200_000),
});
const at = whole.min(-1_000_000).max(1_000_000);
const base = {
  id: z.string().regex(/^[a-z0-9]{1,40}$/),
  name: z.string().max(200),
  visible: z.boolean(),
  opacity: z.number().min(0).max(1),
  clipped: z.boolean(),
  mask: z.strictObject({ surface: SurfaceSchema, x: at, y: at, on: z.boolean() }).nullable(),
};
const blend = z.enum(BLEND_MODES as [string, ...string[]]);
const LayerSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...base,
    kind: z.literal("pixels"),
    blend,
    surface: SurfaceSchema,
    x: at,
    y: at,
    filters: z.array(FilterSchema).max(20),
  }),
  z.strictObject({ ...base, kind: z.literal("adjust"), blend, adjust: AdjustSchema }),
  z.strictObject({
    ...base,
    kind: z.literal("group"),
    blend: z.union([blend, z.literal("pass-through")]),
    children: z.array(base.id).max(1000),
  }),
]);
const HeaderSchema = z.strictObject({
  version: z.literal(1),
  width: whole.min(1).max(MAX_SIDE),
  height: whole.min(1).max(MAX_SIDE),
  active: z.string().max(40),
  root: z.array(base.id).max(1000),
  layers: z.array(LayerSchema).max(1000),
  /** Compressed length of each stored tile and its number of channels, by turns. */
  stored: z.array(whole.min(0).max(1_000_000)).max(200_000),
});

async function through(
  data: Uint8Array,
  how: "deflate-raw" | "inflate",
  limit: number,
): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(
      (how === "inflate"
        ? new DecompressionStream("deflate-raw")
        : new CompressionStream("deflate-raw")) as unknown as ReadableWritablePair<
        Uint8Array,
        Uint8Array
      >,
    );
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error("Too large");
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  return out;
}

/** Each value as the step from the pixel before it; pictures get much smaller that way. */
function steps(tile: Tile, ch: Channels): Uint8Array {
  const out = new Uint8Array(tile.length);
  const plane = TILE * TILE;
  for (let c = 0; c < ch; c++) {
    let last = 0;
    for (let i = 0; i < plane; i++) {
      const v = tile[i * ch + c] as number;
      out[c * plane + i] = v - last;
      last = v;
    }
  }
  return out;
}
function unstep(data: Uint8Array, ch: Channels): Tile {
  const out = new Uint8ClampedArray(data.length);
  const plane = TILE * TILE;
  for (let c = 0; c < ch; c++) {
    let last = 0;
    for (let i = 0; i < plane; i++) {
      last = (last + (data[c * plane + i] as number)) & 255;
      out[i * ch + c] = last;
    }
  }
  return out;
}

export async function saveLayers(
  p: Picture,
  active: string,
  original: Surface | null,
): Promise<Blob> {
  const known = new Map<Tile, number>();
  if (original) for (const [key, tile] of original.tiles) known.set(tile, -1 - key);
  const stored: number[] = [];
  const parts: Uint8Array[] = [];
  const refs = new Map<Tile, number>();
  const pack = async (s: Surface) => {
    const tiles: number[] = [];
    for (const [key, tile] of s.tiles) {
      if (known.get(tile) === -1 - key) {
        tiles.push(key, -1);
        continue;
      }
      const first = tile[0] as number;
      if (s.channels === 1 && tile === plainTile(first)) {
        tiles.push(key, -2 - first);
        continue;
      }
      let ref = refs.get(tile);
      if (ref === undefined) {
        const small = await through(
          steps(tile, s.channels),
          "deflate-raw",
          Number.POSITIVE_INFINITY,
        );
        ref = parts.length;
        refs.set(tile, ref);
        parts.push(small);
        stored.push(small.byteLength, s.channels);
      }
      tiles.push(key, ref);
    }
    return { channels: s.channels, fill: s.fill, tiles };
  };
  const layers = [];
  for (const l of Object.values(p.layers)) {
    const mask = l.mask && { ...l.mask, surface: await pack(l.mask.surface) };
    if (l.kind === "pixels") {
      const { placing: _, ...rest } = l;
      layers.push({ ...rest, mask, surface: await pack(l.surface) });
    } else layers.push({ ...l, mask });
  }
  const header = new TextEncoder().encode(
    JSON.stringify({
      version: 1,
      width: p.width,
      height: p.height,
      active,
      root: p.root,
      layers,
      stored,
    }),
  );
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, header.byteLength, true);
  return new Blob([MAGIC, size, header, ...parts] as BlobPart[], { type: LAYERS_MIME });
}

export type OpenedLayers =
  { ok: true; picture: Picture; active: string } | { ok: false; message: string };
const DAMAGED = { ok: false, message: "The layers of this picture are damaged." } as const;

/** Never throws. `original` is the untouched photograph, for the tiles the file only names. */
export async function openLayers(file: Blob, original: Surface | null): Promise<OpenedLayers> {
  try {
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (new TextDecoder().decode(head.subarray(0, 8)) !== MAGIC) return DAMAGED;
    const length = new DataView(head.buffer).getUint32(8, true);
    if (length > MAX_HEADER || 12 + length > file.size) return DAMAGED;
    const parsed = HeaderSchema.safeParse(JSON.parse(await file.slice(12, 12 + length).text()));
    if (!parsed.success) return DAMAGED;
    const h = parsed.data;
    if (h.width * h.height > MAX_PIXELS || h.stored.length % 2) return DAMAGED;
    let bytes = 0;
    let end = 12 + length;
    const places: { from: number; to: number; ch: Channels }[] = [];
    for (let i = 0; i < h.stored.length; i += 2) {
      const ch = h.stored[i + 1];
      if (ch !== 1 && ch !== 4) return DAMAGED;
      bytes += TILE * TILE * ch;
      places.push({ from: end, to: end + (h.stored[i] as number), ch });
      end += h.stored[i] as number;
    }
    if (end !== file.size) return DAMAGED;
    if (bytes > MAX_BYTES)
      return { ok: false, message: "This picture has more layers than fit into memory." };
    const tiles: Tile[] = [];
    // Read in stretches: one read per tile would be thousands of small ones.
    const STRETCH = 64;
    for (let i = 0; i < places.length; i += STRETCH) {
      const some = places.slice(i, i + STRETCH);
      const start = (some[0] as (typeof some)[0]).from;
      const data = new Uint8Array(
        await file.slice(start, (some.at(-1) as (typeof some)[0]).to).arrayBuffer(),
      );
      const made = await Promise.all(
        some.map(async ({ from, to, ch }) => {
          const want = TILE * TILE * ch;
          const raw = await through(data.subarray(from - start, to - start), "inflate", want);
          if (raw.byteLength !== want) throw new Error("Wrong size");
          return unstep(raw, ch);
        }),
      );
      tiles.push(...made);
    }
    const unpack = (s: z.infer<typeof SurfaceSchema>): Surface => {
      const map = new Map<number, Tile>();
      for (let i = 0; i + 1 < s.tiles.length; i += 2) {
        const key = s.tiles[i] as number;
        const ref = s.tiles[i + 1] as number;
        const tile =
          ref === -1 ? original?.tiles.get(key) : ref < -1 ? plainTile(-2 - ref) : tiles[ref];
        if (!tile || key < 0 || tile.length !== TILE * TILE * s.channels)
          throw new Error("Missing tile");
        map.set(key, tile);
      }
      return { channels: s.channels, fill: s.fill, tiles: map };
    };
    const layers: Record<string, Layer> = {};
    for (const l of h.layers) {
      const mask = l.mask && { ...l.mask, surface: unpack(l.mask.surface) };
      if (mask && mask.surface.channels !== 1) return DAMAGED;
      if (l.kind === "pixels") {
        const surface = unpack(l.surface);
        if (surface.channels !== 4) return DAMAGED;
        layers[l.id] = { ...l, mask, surface } as Layer;
      } else layers[l.id] = { ...l, mask } as Layer;
    }
    // Every layer exactly once in the tree, which also rules out circles.
    const seen = new Set<string>();
    const walk = (ids: readonly string[], depth: number): boolean =>
      depth < 50 &&
      ids.every((id) => {
        const l = layers[id];
        if (!l || seen.has(id)) return false;
        seen.add(id);
        return l.kind !== "group" || walk(l.children, depth + 1);
      });
    if (!walk(h.root, 0) || seen.size !== h.layers.length || !h.root.length) return DAMAGED;
    return {
      ok: true,
      active: layers[h.active] ? h.active : (h.root.at(-1) as string),
      picture: { width: h.width, height: h.height, layers, root: h.root, selection: null },
    };
  } catch {
    return DAMAGED;
  }
}
