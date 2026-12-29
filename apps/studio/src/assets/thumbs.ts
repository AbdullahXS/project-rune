/**
 * Small pictures of files. Each is made once, one at a time, when it is first seen, and kept by the
 * hash of its file. Drawings need none: they are drawn from the design itself.
 */
import type { Asset } from "@rune/document";
import { useEffect, useState } from "react";
import { reportError } from "../engine/errors.ts";
import { getPlatform } from "../platform/index.ts";
import type { ColourName } from "./colours.ts";
import { recall, remember } from "./index-db.ts";

export interface Thumb {
  v: typeof VERSION;
  /** `ink`: one shape, shown in the colour of the text. `none`: nothing can be shown. */
  as: "picture" | "ink" | "none";
  mime?: string;
  bytes?: ArrayBuffer;
  colours?: ColourName[];
  /** Tells two copies of one picture, see stock/fit/phash.ts. */
  hash?: string;
}
export const VERSION = 1;
/** Longest side: sharp at 190 px on a dense screen. */
export const SIDE = 320;

export type StoredAsset = Exclude<Asset, { kind: "vector" }>;

/** Larger files are not read just to be listed: they get their picture when they are opened. */
const WITHOUT_ASKING: Partial<Record<Asset["kind"], number>> = {
  video: 400e6,
  audio: 80e6,
  model: 60e6,
  mesh: 60e6,
  environment: 60e6,
};
export const isHeavy = (asset: StoredAsset) =>
  asset.storage.bytes > (WITHOUT_ASKING[asset.kind] ?? Number.POSITIVE_INFINITY) ||
  (asset.kind === "audio" && asset.storage.duration > 1200);

/** Kept in memory while the app runs; the oldest go first. */
const KEEP = 600;
const ready = new Map<string, { thumb: Thumb; url: string | null }>();
function hold(key: string, thumb: Thumb) {
  const old = ready.get(key);
  if (old?.url) URL.revokeObjectURL(old.url);
  const url = thumb.bytes
    ? URL.createObjectURL(new Blob([thumb.bytes], { type: thumb.mime ?? "image/webp" }))
    : null;
  ready.delete(key);
  ready.set(key, { thumb, url });
  if (ready.size > KEEP) {
    const [first] = ready.keys();
    const gone = ready.get(first as string);
    // Somebody may still show it: an address is let go only a while later.
    if (gone?.url) setTimeout(() => URL.revokeObjectURL(gone.url as string), 60_000);
    ready.delete(first as string);
  }
  return ready.get(key) as { thumb: Thumb; url: string | null };
}

interface Job {
  asset: StoredAsset;
  file?: Blob | undefined;
  wanted: number;
  done: ((thumb: Thumb | null) => void)[];
}
const jobs = new Map<string, Job>();
let working = false;

/** The one asked for last goes first: it is what is on screen now. */
async function work() {
  if (working) return;
  working = true;
  try {
    for (;;) {
      const [key, job] = [...jobs].filter(([, j]) => j.wanted > 0).at(-1) ?? [];
      if (!key || !job) break;
      jobs.delete(key);
      const thumb = await make(job.asset, job.file).catch((error) => {
        reportError(error, "thumbnail");
        return null;
      });
      if (thumb) {
        hold(key, thumb);
        await remember("thumbs", key, thumb);
      }
      for (const done of job.done) done(thumb);
      // The window gets its turn between two of them.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    working = false;
  }
}

async function make(asset: StoredAsset, given?: Blob): Promise<Thumb | null> {
  const file = given ?? (await getPlatform().blobs.getFile(asset.storage.sha256));
  // Not on this device now; it may come, so nothing is kept.
  if (!file) return null;
  const { drawThumb } = await import("./thumb-draw.ts");
  return drawThumb(asset, file);
}

/** Asks for one; the returned function says that nobody needs it any more. */
function want(asset: StoredAsset, done: (thumb: Thumb | null) => void, file?: Blob): () => void {
  const key = asset.storage.sha256;
  const job = jobs.get(key) ?? { asset, file, wanted: 0, done: [] };
  job.wanted++;
  job.file ??= file;
  job.done.push(done);
  // To the end of the queue, where the next one is taken from.
  jobs.delete(key);
  jobs.set(key, job);
  void work();
  let over = false;
  return () => {
    if (over) return;
    over = true;
    job.wanted--;
    if (job.wanted === 0 && jobs.get(key) === job) jobs.delete(key);
  };
}

/** Made from the file that has just been chosen, while it is at hand. */
export function thumbFromFile(asset: Asset, file: Blob): void {
  if (asset.kind !== "vector") want(asset, () => {}, file);
}

/** Those of all these files that have none yet, one after the other. Large files are left out. */
export async function makeThumbs(
  assets: readonly Asset[],
  known: ReadonlyMap<string, unknown>,
  signal: AbortSignal,
  onMade: (key: string, thumb: Thumb, left: number) => void,
): Promise<void> {
  const todo = assets.filter(
    (a): a is StoredAsset => a.kind !== "vector" && !known.has(a.storage.sha256) && !isHeavy(a),
  );
  for (const [i, asset] of todo.entries()) {
    if (signal.aborted) return;
    const thumb = await new Promise<Thumb | null>((done) => {
      const stop = want(asset, done);
      signal.addEventListener("abort", () => {
        stop();
        done(null);
      });
    });
    if (thumb && !signal.aborted) onMade(asset.storage.sha256, thumb, todo.length - i - 1);
  }
}

export interface ThumbView {
  url: string | null;
  as: Thumb["as"];
  state: "waiting" | "ready" | "heavy" | "missing";
}
const WAITING: ThumbView = { url: null, as: "none", state: "waiting" };

/** `seen`: it is on screen. `ask`: also for a file that is large. */
export function useThumb(asset: Asset, seen: boolean, ask = false): ThumbView {
  const key = asset.kind === "vector" ? "" : asset.storage.sha256;
  const shown = (): ThumbView => {
    const held = ready.get(key);
    return held ? { url: held.url, as: held.thumb.as, state: "ready" } : WAITING;
  };
  const [view, setView] = useState<ThumbView>(shown);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a file is known by its hash
  useEffect(() => {
    setView(shown());
    if (!seen || asset.kind === "vector" || ready.has(key)) return;
    let live = true;
    let stop = () => {};
    void recall("thumbs", key).then((kept) => {
      if (!live) return;
      if (kept?.v === VERSION) {
        const { url } = hold(key, kept);
        return setView({ url, as: kept.as, state: "ready" });
      }
      if (isHeavy(asset) && !ask) return setView({ ...WAITING, state: "heavy" });
      stop = want(asset, (thumb) => {
        if (live) setView(thumb ? shown() : { ...WAITING, state: "missing" });
      });
    });
    return () => {
      live = false;
      stop();
    };
  }, [key, seen, ask]);
  return view;
}
