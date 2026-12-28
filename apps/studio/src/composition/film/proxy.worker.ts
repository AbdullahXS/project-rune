import { makeProxy, ProxyError } from "@rune/render/proxy";

export type ProxyJob = { file: Blob; name: string } | "stop";
export type ProxyNews = { share: number } | { done: true } | { failed: string; known: boolean };

const tell = (news: ProxyNews) => self.postMessage(news);
const stop = new AbortController();

self.onmessage = async ({ data }: MessageEvent<ProxyJob>) => {
  if (data === "stop") return stop.abort();
  try {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle("proxies", { create: true });
    const file = await folder.getFileHandle(data.name, { create: true });
    // What is written appears only when the stream is closed: there is never half a file.
    const out = await file.createWritable();
    await makeProxy({
      file: data.file,
      out: out as unknown as Parameters<typeof makeProxy>[0]["out"],
      signal: stop.signal,
      onProgress: (share) => tell({ share }),
    });
    tell({ done: true });
  } catch (error) {
    const full = error instanceof DOMException && error.name === "QuotaExceededError";
    tell({
      failed: full
        ? "There is no room left on this device"
        : String((error as Error)?.message ?? error),
      known: full || error instanceof ProxyError || stop.signal.aborted,
    });
  }
};
