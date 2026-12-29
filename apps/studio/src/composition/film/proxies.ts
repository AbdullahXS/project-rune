import type { RuneDocument } from "@rune/document";
import { create } from "zustand";
import { reportError } from "../../engine/errors.ts";
import { getPlatform } from "../../platform/index.ts";
import { isWhole, privateFiles } from "../../platform/private-file.ts";
import type { ProxyJob, ProxyNews } from "./proxy.worker.ts";

/**
 * Small stand-ins for large footage. They belong to this device, not to the project: they lie in
 * the app's private files under the hash of the original, and can be made again at any time.
 */

export type ProxyState =
  | { is: "waiting" }
  | { is: "making"; share: number }
  | { is: "ready"; bytes: number }
  | { is: "failed"; why: string };

interface Proxies {
  /** By the hash of the original. */
  of: ReadonlyMap<string, ProxyState>;
  /** The preview shows stand-ins where there are any. */
  shown: boolean;
}

export const useProxies = create<Proxies>(() => ({ of: new Map(), shown: true }));

const put = (sha: string, state: ProxyState | null) => {
  const of = new Map(useProxies.getState().of);
  if (state) of.set(sha, state);
  else of.delete(sha);
  useProxies.setState({ of });
};

const nameOf = (sha: string) => `${sha}.mp4`;
const folder = async () => {
  const root = await privateFiles();
  if (!root) throw new DOMException("No private files here", "NotFoundError");
  return root.getDirectoryHandle("proxies", { create: true });
};

let found: Promise<void> | null = null;
/** Looks once what is there from before, and clears away what lost its original. */
export function findProxies(): Promise<void> {
  found ??= (async () => {
    if (!(await privateFiles())) return;
    const here = await folder();
    for await (const [name, handle] of here as unknown as AsyncIterable<
      [string, FileSystemHandle]
    >) {
      const sha = /^([0-9a-f]{64})\.mp4$/.exec(name)?.[1];
      if (!sha || handle.kind !== "file" || useProxies.getState().of.has(sha)) continue;
      const file = await (handle as FileSystemFileHandle).getFile();
      if (file.size > 0 && (await isWhole(file)) && (await getPlatform().blobs.has(sha))) {
        put(sha, { is: "ready", bytes: file.size });
      } else await here.removeEntry(name).catch(() => {});
    }
  })().catch((error) => {
    reportError(error, "proxies");
  });
  return found;
}

const shaOf = (doc: RuneDocument, assetId: string) => {
  const asset = doc.assets[assetId];
  return asset?.kind === "video" ? asset.storage.sha256 : null;
};

/** The stand-in the preview reads instead of the original, or null. */
export async function proxyOf(doc: RuneDocument, assetId: string): Promise<Blob | null> {
  await findProxies();
  const sha = shaOf(doc, assetId);
  const { of, shown } = useProxies.getState();
  if (!sha || !shown || of.get(sha)?.is !== "ready") return null;
  try {
    return await (await (await folder()).getFileHandle(nameOf(sha))).getFile();
  } catch {
    put(sha, null);
    return null;
  }
}

const queue: string[] = [];
let work: { sha: string; worker: Worker } | null = null;

/** Makes stand-ins one after another; footage that has one is left out. */
export function makeProxies(shas: readonly string[]) {
  for (const sha of shas) {
    const is = useProxies.getState().of.get(sha)?.is;
    if (is && is !== "failed") continue;
    put(sha, { is: "waiting" });
    queue.push(sha);
  }
  void next();
}

async function next() {
  const sha = queue[0];
  if (work || !sha) return;
  queue.shift();
  const worker = new Worker(new URL("./proxy.worker.ts", import.meta.url), { type: "module" });
  work = { sha, worker };
  put(sha, { is: "making", share: 0 });
  const end = (state: ProxyState | null) => {
    if (work?.worker !== worker) return;
    worker.terminate();
    work = null;
    put(sha, state);
    if (state?.is !== "ready") void dropFile(sha);
    void next();
  };
  worker.onerror = (e) => end({ is: "failed", why: e.message || "It could not be made" });
  worker.onmessage = async ({ data }: MessageEvent<ProxyNews>) => {
    if ("share" in data) return put(sha, { is: "making", share: data.share });
    if ("failed" in data) {
      if (!data.known) reportError(new Error(data.failed), "proxy");
      return end({ is: "failed", why: data.known ? data.failed : "It could not be made" });
    }
    const file = await (await (await folder()).getFileHandle(nameOf(sha))).getFile();
    end({ is: "ready", bytes: file.size });
  };
  try {
    if (!(await privateFiles())) {
      return end({ is: "failed", why: "This browser does not let Rune keep files here" });
    }
    const file = await getPlatform().blobs.getFile(sha);
    if (!file) return end({ is: "failed", why: "The footage is not on this device" });
    worker.postMessage({ file, name: nameOf(sha) } satisfies ProxyJob);
  } catch (error) {
    reportError(error, "proxy");
    end({ is: "failed", why: "It could not be made" });
  }
}

const dropFile = async (sha: string) => {
  // A stopped worker may hold the file a moment longer.
  for (let i = 0; i < 10; i++) {
    try {
      return await (await folder()).removeEntry(nameOf(sha));
    } catch (error) {
      if ((error as DOMException).name === "NotFoundError") return;
      await new Promise((done) => setTimeout(done, 200));
    }
  }
};

/** Stops making a stand-in, or deletes a finished one. */
export function dropProxies(shas: readonly string[]) {
  for (const sha of shas) {
    const at = queue.indexOf(sha);
    if (at >= 0) queue.splice(at, 1);
    if (work?.sha === sha) {
      work.worker.terminate();
      work = null;
      void next();
    }
    put(sha, null);
    void dropFile(sha);
  }
}
