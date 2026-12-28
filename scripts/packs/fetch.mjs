/**
 * Downloads for the pack builder: one at a time, named "Rune", in streams to a folder outside the
 * repository. What is already there is not asked for again.
 */
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync } from "node:fs";
import { readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const MB = 1024 * 1024;
const PAUSE = 400;
/** Wikimedia answers faster requests with "too many". */
const PAUSE_WIKIMEDIA = 4000;
/** Everything one run may fetch. */
const BUDGET = 3000 * MB;
const TRIES = 8;
let folder = "";
let spent = 0;
let last = 0;

export function useFolder(path) {
  folder = path;
  mkdirSync(folder, { recursive: true });
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const nameOf = (url) => createHash("sha256").update(url).digest("hex").slice(0, 32);

async function ask(url) {
  const pause = /\.wikimedia\.org$/.test(new URL(url).hostname) ? PAUSE_WIKIMEDIA : PAUSE;
  for (let n = 1; ; n++) {
    await wait(Math.max(0, last + pause - Date.now()));
    last = Date.now();
    let problem;
    try {
      const answer = await fetch(url, {
        headers: { "user-agent": "Rune" },
        signal: AbortSignal.timeout(120_000),
      });
      if (answer.ok) return answer;
      problem = new Error(`${answer.status} from ${url}`);
      if (answer.status !== 429 && answer.status < 500)
        throw Object.assign(problem, { final: true });
      const later = Number(answer.headers.get("retry-after"));
      if (later > 0) {
        console.log(`${new URL(url).hostname} asks to wait ${later} s`);
        await wait(Math.min(later, 3600) * 1000);
      }
    } catch (error) {
      if (error.final) throw error;
      problem = error;
    }
    if (n === TRIES) throw problem;
    await wait(3000 * n);
  }
}

/** A file's place on disk, fetched if it is not there yet. */
export async function getFile(url, max = 80 * MB) {
  const path = join(folder, nameOf(url));
  if (existsSync(path)) return path;
  const answer = await ask(url);
  let size = 0;
  const count = new Transform({
    transform(piece, _encoding, done) {
      size += piece.length;
      spent += piece.length;
      if (size > max) done(new Error(`Larger than ${max} bytes: ${url}`));
      else if (spent > BUDGET) done(new Error("This run has fetched as much as it may"));
      else done(null, piece);
    },
  });
  const part = `${path}.part`;
  try {
    await pipeline(answer.body, count, createWriteStream(part));
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
  await rename(part, path);
  return path;
}

export const getText = async (url) => readFile(await getFile(url, 8 * MB), "utf8");
export const getJson = async (url) => JSON.parse(await getText(url));

/** Something made from downloads, such as a model put together from its parts. */
export async function made(key, make) {
  const path = join(folder, nameOf(key));
  if (!existsSync(path)) {
    await writeFile(`${path}.part`, await make());
    await rename(`${path}.part`, path);
  }
  return path;
}

/** The day a file was fetched, which stays the same when a pack is built again. */
export async function dayOf(path) {
  const { mtime } = await stat(path);
  const two = (n) => String(n).padStart(2, "0");
  return `${mtime.getFullYear()}-${two(mtime.getMonth() + 1)}-${two(mtime.getDate())}`;
}

export async function hashOf(path) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}
