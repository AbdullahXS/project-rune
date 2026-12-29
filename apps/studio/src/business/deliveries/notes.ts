/**
 * Takes out of a file from this computer what cameras and phones write into it: the place, the
 * device, its owner. Nothing is encoded anew: pictures lose the parts that hold notes, and in
 * films those parts are blanked where they stand, because a film points into itself by position.
 */

export interface Cleaned {
  file: File;
  /** Notes may be left in it: this kind of file cannot be cleaned for certain. */
  unsure: boolean;
}

/** From cameras, or holding whole photos with their notes. Not read here. */
const MAY_HOLD =
  /\.(tiff?|dng|cr[23]|nef|nrw|arw|raf|orf|rw2|pef|srw|3fr|iiq|exr|psd|psb|jxl|jp2|avi|mts|m2ts|insv)$/i;
const FREE = [0x66, 0x72, 0x65, 0x65]; // "free": every player skips it
const MAX_INDEX = 64 * 1024 * 1024;

const text = (b: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...b.subarray(at, at + length));

interface Box {
  type: string;
  start: number;
  body: number;
  end: number;
}

class Unsure extends Error {}

function boxAt(head: Uint8Array, start: number, to: number): Box {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  let size = view.getUint32(0);
  let body = start + 8;
  if (size === 1) {
    size = Number(view.getBigUint64(8));
    body = start + 16;
  } else if (size === 0) size = to - start;
  const end = start + size;
  if (end > to || end < body) throw new Unsure();
  return { type: text(head, 4, 4), start, body, end };
}

function boxes(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  // Four zero bytes may close a list of QuickTime.
  for (let at = from; at + 8 <= to; ) {
    const box = boxAt(b.subarray(at, Math.min(at + 16, b.length)), at, to);
    out.push(box);
    at = box.end;
  }
  return out;
}

async function topBoxes(file: Blob): Promise<Box[]> {
  const out: Box[] = [];
  for (let at = 0; at + 8 <= file.size; ) {
    const head = new Uint8Array(await file.slice(at, at + 16).arrayBuffer());
    const box = boxAt(head, at, file.size);
    out.push(box);
    at = box.end;
  }
  return out;
}

/** Kept of the user's data: whose it is, chapters, and what a player needs. */
const KEPT = new Set(["cprt", "\u00a9cpy", "chpl", "hnti", "hinf", "free", "skip"]);
const PLACES = new Set(["\u00a9xyz", "loci"]);
/** Tracks a person sees or hears. Others hold what a camera measured, such as where it was. */
const SHOWN = new Set(["vide", "soun", "text", "sbtl", "subt", "clcp", "tmcd", "pict", "hint"]);

/** Where the samples of a track are in the file. */
function samplesOf(moov: Uint8Array, stbl: Box): [number, number][] {
  const view = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
  const parts = boxes(moov, stbl.body, stbl.end);
  const table = (type: string) => parts.find((p) => p.type === type)?.body;
  const [stsc, stsz] = [table("stsc"), table("stsz")];
  const wide = table("co64");
  const stco = wide ?? table("stco");
  if (stsc === undefined || stsz === undefined || stco === undefined) throw new Unsure();
  const same = view.getUint32(stsz + 4);
  const count = view.getUint32(stsz + 8);
  const sizeOf = (n: number) => same || view.getUint32(stsz + 12 + n * 4);
  const chunks = view.getUint32(stco + 4);
  const runs = view.getUint32(stsc + 4);
  const out: [number, number][] = [];
  let sample = 0;
  let run = 0;
  for (let chunk = 0; chunk < chunks; chunk++) {
    while (run + 1 < runs && view.getUint32(stsc + 8 + (run + 1) * 12) <= chunk + 1) run++;
    const start =
      wide === undefined
        ? view.getUint32(stco + 8 + chunk * 4)
        : Number(view.getBigUint64(stco + 8 + chunk * 8));
    let length = 0;
    for (let i = view.getUint32(stsc + 12 + run * 12); i > 0 && sample < count; i--)
      length += sizeOf(sample++);
    out.push([start, start + length]);
  }
  if (sample < count) throw new Unsure();
  return out;
}

async function cleanFilm(file: File, top: Box[]): Promise<File> {
  const moovBox = top.find((b) => b.type === "moov");
  if (!moovBox || moovBox.end - moovBox.start > MAX_INDEX) throw new Unsure();
  const moov = new Uint8Array(await file.slice(moovBox.start, moovBox.end).arrayBuffer());
  const blanks: [number, number][] = [];
  const drop = (b: Box) => {
    moov.set(FREE, b.start + 4);
    moov.fill(0, b.body, b.end);
  };
  const inside = boxes(moov, moovBox.body - moovBox.start, moov.length);
  const child = (parent: Box, type: string) =>
    boxes(moov, parent.body, parent.end).find((b) => b.type === type);
  const tracks = inside
    .filter((b) => b.type === "trak")
    .map((trak) => {
      const mdia = child(trak, "mdia");
      const hdlr = mdia && child(mdia, "hdlr");
      if (!mdia || !hdlr) throw new Unsure();
      return { trak, mdia, kind: text(moov, hdlr.body + 8, 4) };
    });
  const film = tracks.some((t) => t.kind === "vide");
  const words = (b: Box) => new TextDecoder("latin1").decode(moov.subarray(b.body, b.end));
  /** A song keeps its title and cover; a film loses everything that is not needed to play it. */
  const hides = (b: Box) => {
    if (b.type === "meta") return film || words(b).includes("location");
    return PLACES.has(b.type) || (film && !KEPT.has(b.type));
  };
  const notes = (among: Box[]) => {
    for (const box of among) {
      if (box.type === "uuid" || (box.type === "meta" && hides(box))) drop(box);
      else if (box.type === "udta")
        for (const item of boxes(moov, box.body, box.end)) if (hides(item)) drop(item);
    }
  };
  for (const { trak, mdia, kind } of tracks) {
    if (SHOWN.has(kind)) {
      notes(boxes(moov, trak.body, trak.end));
      continue;
    }
    // Its samples may come in pieces that are listed elsewhere.
    if (top.some((b) => b.type === "moof")) throw new Unsure();
    const minf = child(mdia, "minf");
    const stbl = minf && child(minf, "stbl");
    if (!stbl) throw new Unsure();
    blanks.push(...samplesOf(moov, stbl));
    drop(trak);
  }
  notes(inside);

  const pieces: [number, number, Uint8Array][] = [[moovBox.start, moovBox.end, moov]];
  for (const [start, end] of blanks) {
    if (end > file.size || end < start) throw new Unsure();
    if (end > start) pieces.push([start, end, new Uint8Array(end - start)]);
  }
  for (const b of top) {
    if (!["uuid", "meta", "udta"].includes(b.type)) continue;
    const blank = new Uint8Array(b.end - b.start);
    blank.set(new Uint8Array(await file.slice(b.start, b.body).arrayBuffer()));
    blank.set(FREE, 4);
    pieces.push([b.start, b.end, blank]);
  }
  pieces.sort((a, b) => a[0] - b[0]);
  const out: BlobPart[] = [];
  let at = 0;
  for (const [start, end, bytes] of pieces) {
    if (start < at) throw new Unsure();
    out.push(file.slice(at, start), bytes as BlobPart);
    at = end;
  }
  out.push(file.slice(at));
  return new File(out, file.name, { type: file.type, lastModified: file.lastModified });
}

export async function withoutNotes(file: File): Promise<Cleaned> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  try {
    if (text(head, 4, 4) === "ftyp" || ["moov", "wide", "mdat"].includes(text(head, 4, 4))) {
      const top = await topBoxes(file);
      if (top.some((b) => b.type === "moov"))
        return { file: await cleanFilm(file, top), unsure: false };
    }
    const picture =
      (head[0] === 0xff && head[1] === 0xd8) ||
      text(head, 1, 3) === "PNG" ||
      (text(head, 0, 4) === "RIFF" && text(head, 8, 4) === "WEBP") ||
      text(head, 0, 4) === "GIF8" ||
      text(head, 4, 4) === "ftyp";
    if (!picture) return { file, unsure: MAY_HOLD.test(file.name) };
    const { stripPicture } = await import("@rune/print");
    const clean = stripPicture(new Uint8Array(await file.arrayBuffer()));
    if (!clean) return { file, unsure: true };
    const same = { type: file.type, lastModified: file.lastModified };
    return { file: new File([clean as BlobPart], file.name, same), unsure: false };
  } catch (error) {
    if (error instanceof Unsure || error instanceof RangeError) return { file, unsure: true };
    throw error;
  }
}
