/** Finds out what kind of RAW file this is, from its bytes, and reads it. */
import { Bytes, damaged, RawError } from "./bytes.ts";
import { readArw } from "./decode/arw.ts";
import { readCr2 } from "./decode/cr2.ts";
import { readDng } from "./decode/dng.ts";
import { readNef } from "./decode/nef.ts";
import { readOrf } from "./decode/orf.ts";
import { readPef } from "./decode/pef.ts";
import { readRaf } from "./decode/raf.ts";
import { readRw2 } from "./decode/rw2.ts";
import type { RawPhoto } from "./photo.ts";
import { type Lists, readTiff } from "./tiff.ts";

export const RAW_ACCEPT = [".dng", ".cr2", ".nef", ".arw", ".raf", ".orf", ".rw2", ".pef"];
export const MAX_RAW_BYTES = 300 * 1024 * 1024;

const ascii = (b: Uint8Array, at: number, n: number) =>
  String.fromCharCode(...b.subarray(at, at + n));

/** Whether the first bytes may belong to a RAW file. TIFF pictures begin the same. */
export function looksLikeRaw(head: Uint8Array): boolean {
  if (head.length < 16) return false;
  if (ascii(head, 0, 15) === "FUJIFILMCCD-RAW") return true;
  if (ascii(head, 4, 8) === "ftypcrx ") return true;
  return ["II*\0", "MM\0*", "IIRO", "IIRS", "MMOR", "IIU\0"].includes(ascii(head, 0, 4));
}

function byMaker(file: Bytes, lists: Lists): RawPhoto {
  const { main, all } = lists;
  if (main.has(50706)) return readDng(lists);
  if (file.u16(2, file.little) === 0x55) return readRw2(file, lists);
  const make = (main.text(271) || (all.find((l) => l.text(271))?.text(271) ?? "")).toLowerCase();
  if (make.startsWith("canon") && all.some((l) => l.has(50752))) return readCr2(file, lists);
  if (make.startsWith("nikon")) return readNef(file, lists);
  if (make.startsWith("sony")) return readArw(file, lists);
  if (make.startsWith("olympus") || make.startsWith("om digital")) return readOrf(file, lists);
  if (make.startsWith("pentax") || make.startsWith("ricoh")) return readPef(file, lists);
  throw new RawError("RAW files of this camera cannot be read yet. Convert it to DNG first.");
}

/** Reads a RAW file. Throws a `RawError` with a message for people, whatever the file holds. */
export function openRaw(data: Uint8Array): RawPhoto {
  if (data.length > MAX_RAW_BYTES) throw new RawError("This RAW file is larger than 300 MB.");
  if (!looksLikeRaw(data)) throw new RawError("This is not a RAW file that Rune knows.");
  try {
    const file = new Bytes(data);
    if (ascii(data, 0, 8) === "FUJIFILM") return checked(readRaf(file));
    if (ascii(data, 4, 4) === "ftyp") {
      throw new RawError("Canon CR3 cannot be read yet. Convert it to DNG first.");
    }
    return checked(byMaker(file, readTiff(file)));
  } catch (e) {
    if (e instanceof RawError) throw e;
    // Broken numbers can fail anywhere; people get one plain answer.
    throw damaged();
  }
}

/** Levels from the file must leave room for a picture between them. */
function checked(photo: RawPhoto): RawPhoto {
  const { black } = photo;
  const most = Math.max(...black.values);
  if (!(photo.white > 0) || !Number.isFinite(most)) throw damaged();
  if (most >= photo.white * 0.9 || Math.min(...black.values) < 0) {
    black.values.fill(0);
  }
  return photo;
}
