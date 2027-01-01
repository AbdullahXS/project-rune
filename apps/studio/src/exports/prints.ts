/**
 * What a file is known by. Two ways to say it, because a film is made piece by piece and its
 * beginning is written last: nobody can work out its SHA-256 without reading all of it again.
 *
 * On this device a hash is written as base64url, 43 characters. The 64 digits that a stored file is
 * named with keep that file from being cleaned up wherever they stand in a record, and make a backup
 * look for it (platform/web-blobs.ts). A file that was only exported is not stored.
 */
import { openZip } from "../features/zip.ts";
import { CHUNK_BYTES, fileChunks, sha256File } from "../platform/hash.ts";
import { Sha256 } from "../platform/sha256.ts";

/** Files of one ZIP that are known one by one. */
export const MAX_INSIDE = 2000;
/** A packed file is unpacked into memory whole. */
const MAX_UNPACKED = 64 * 1024 ** 2;
/** Below this a worker takes longer to start than the work itself. */
const QUICK = 1024 ** 2;

export interface Prints {
  /** SHA-256 as 64 digits, as the server knows files. */
  sha256: string;
  /** The hash of the hashes of its pieces, see `Pieces`. */
  pieces: string;
  /** What is in a ZIP. */
  inside: { hash: string; name: string }[];
}

const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

/** 64 digits as the 43 characters used here. */
export const short = (sha256: string): string =>
  base64url(Uint8Array.from(sha256.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16)));

const digest = async (bytes: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));

async function joined(digests: readonly Uint8Array[]): Promise<string> {
  const all = new Uint8Array(digests.length * 32);
  for (const [i, one] of digests.entries()) all.set(one, i * 32);
  return base64url(await digest(all));
}

/** Follows a file while it is written, in the order it comes. Holds two pieces of it. */
export class Pieces {
  size = 0;
  private readonly head = new Uint8Array(CHUNK_BYTES);
  private piece = this.head;
  private at = 0;
  private digests: Promise<Uint8Array>[] = [];
  /** Something was changed that has been left behind already. */
  private lost = false;

  write(data: Uint8Array, position: number): void {
    for (let done = 0; done < data.length; ) {
      const index = Math.floor((position + done) / CHUNK_BYTES);
      const from = (position + done) % CHUNK_BYTES;
      const part = data.subarray(done, done + CHUNK_BYTES - from);
      while (this.at < index) this.next();
      // The beginning is kept until the end: the lengths in the head of a film are known last.
      if (index === 0) this.head.set(part, from);
      else if (index === this.at) this.piece.set(part, from);
      else this.lost = true;
      done += part.length;
      this.size = Math.max(this.size, position + done);
    }
  }

  private next() {
    if (this.at > 0) this.digests.push(digest(this.piece));
    this.at++;
    this.piece = new Uint8Array(CHUNK_BYTES);
  }

  restart(): void {
    this.size = this.at = 0;
    this.digests = [];
    this.lost = false;
    this.head.fill(0);
    this.piece = this.head;
  }

  /** Null when it cannot be said. */
  async done(): Promise<string | null> {
    if (this.lost) return null;
    const first = digest(this.head.subarray(0, Math.min(this.size, CHUNK_BYTES)));
    const last =
      this.at > 0 ? [digest(this.piece.subarray(0, this.size - this.at * CHUNK_BYTES))] : [];
    return joined(await Promise.all([first, ...this.digests, ...last]));
  }
}

async function insideOf(file: Blob): Promise<Prints["inside"]> {
  // Not one of ours, or damaged: then only the whole of it is known.
  const zip = await openZip(file, 60_000).catch(() => null);
  const out: Prints["inside"] = [];
  for (const entry of zip?.entries ?? []) {
    if (out.length === MAX_INSIDE) break;
    if (entry.size === 0 || (!entry.stored && entry.size > MAX_UNPACKED)) continue;
    const content = entry.stored
      ? await zip?.raw(entry)
      : new Blob([(await zip?.bytes(entry)) as BlobPart]);
    if (content) out.push({ hash: short(await sha256File(content)), name: entry.name });
  }
  return out;
}

/** Reads the file in pieces. `unzip`: also what is in it. */
export async function printsHere(file: Blob, unzip: boolean): Promise<Prints> {
  const whole = new Sha256();
  const digests: Uint8Array[] = [];
  for await (const piece of fileChunks(file)) {
    whole.update(piece);
    digests.push(await digest(piece));
  }
  if (digests.length === 0) digests.push(await digest(new Uint8Array(0)));
  return {
    sha256: whole.hex(),
    pieces: await joined(digests),
    inside: unzip ? await insideOf(file) : [],
  };
}

/** The same beside the page, so that nobody waits for it while drawing. */
export function printsOf(file: Blob, unzip = false): Promise<Prints> {
  if (file.size < QUICK || typeof Worker === "undefined") return printsHere(file, unzip);
  return new Promise((done, fail) => {
    const worker = new Worker(new URL("./prints.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Prints | null>) => {
      worker.terminate();
      if (data) done(data);
      else fail(new Error("The file couldn't be read."));
    };
    // Offline before its first use: then here, a little at a time.
    worker.onerror = () => {
      worker.terminate();
      printsHere(file, unzip).then(done, fail);
    };
    worker.postMessage({ file, unzip });
  });
}
