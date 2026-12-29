/**
 * The server says what changed, so nothing has to ask on a timer. One stream per browser: the tab
 * that holds the lock reads it and tells the others. While it is down, `isLive()` is false and
 * screens fall back to their timers.
 */
import { api } from "../api/client.ts";

export interface LiveEvent {
  /** `resync`: something may have been missed, ask again. `beat`: the stream is well. */
  topic: "resync" | "beat" | "activity" | "notifications" | "project" | "presence" | "comments";
  org_id?: string | null;
  object_type?: string | null;
  object_id?: string | null;
  revision?: number;
}

export type OpenStream = (signal: AbortSignal) => Promise<ReadableStream<Uint8Array> | null>;

export interface LiveOptions {
  open: OpenStream;
  /** No sign of life for this long and the stream counts as cut. The server beats every 8 s. */
  silenceMs?: number;
  retryBaseMs?: number;
  retryMaxMs?: number;
  /** Shares one stream between tabs; without them every tab has its own. */
  locks?: LockManager | undefined;
  channel?: (() => BroadcastChannel) | undefined;
}

type Message = { event: LiveEvent } | { live: boolean } | { ask: true };

export function createLive(options: LiveOptions) {
  const { open, silenceMs = 25_000, retryBaseMs = 1000, retryMaxMs = 30_000 } = options;
  const events = new Set<(event: LiveEvent) => void>();
  const watchers = new Set<() => void>();
  let live = false;
  let stopper: AbortController | undefined;
  let channel: BroadcastChannel | undefined;
  let leading = false;
  let silence: ReturnType<typeof setTimeout> | undefined;

  const setLive = (next: boolean) => {
    if (live === next) return;
    live = next;
    if (leading) channel?.postMessage({ live } satisfies Message);
    for (const w of watchers) w();
  };
  const emit = (event: LiveEvent) => {
    for (const listener of events) listener(event);
  };

  const listen = (message: MessageEvent<Message>) => {
    const data = message.data;
    if (leading) {
      if ("ask" in data) channel?.postMessage({ live } satisfies Message);
      return;
    }
    if ("ask" in data) return;
    clearTimeout(silence);
    // The tab holding the stream can be frozen or closed without a word.
    silence = setTimeout(() => setLive(false), silenceMs + 5000);
    if ("live" in data) setLive(data.live);
    else {
      setLive(true);
      emit(data.event);
    }
  };

  /** Reads one stream to its end. */
  const read = async (signal: AbortSignal) => {
    const cut = new AbortController();
    const stop = () => cut.abort();
    signal.addEventListener("abort", stop);
    let watchdog = setTimeout(stop, silenceMs);
    try {
      const stream = await open(cut.signal);
      if (!stream) return;
      const reader = stream.getReader();
      cut.signal.addEventListener("abort", () => void reader.cancel().catch(() => {}));
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done || cut.signal.aborted) return;
        clearTimeout(watchdog);
        watchdog = setTimeout(stop, silenceMs);
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";
        for (const frame of frames) {
          if (!frame.startsWith("data: ")) continue;
          let event: LiveEvent | { topic: "ready" };
          try {
            event = JSON.parse(frame.slice(6));
          } catch {
            continue;
          }
          setLive(true);
          const told: LiveEvent = event.topic === "ready" ? { topic: "resync" } : event;
          channel?.postMessage({ event: told } satisfies Message);
          emit(told);
        }
      }
    } catch {
      // Cut: the caller tries again.
    } finally {
      clearTimeout(watchdog);
      signal.removeEventListener("abort", stop);
      setLive(false);
    }
  };

  const run = async (signal: AbortSignal) => {
    leading = true;
    clearTimeout(silence);
    setLive(false);
    let wait = retryBaseMs;
    while (!signal.aborted) {
      const since = Date.now();
      await read(signal);
      if (signal.aborted) break;
      // A stream that lasted was fine; one that failed at once is retried ever more slowly.
      wait = Date.now() - since > retryMaxMs ? retryBaseMs : Math.min(wait * 2, retryMaxMs);
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          globalThis.removeEventListener?.("online", done);
          signal.removeEventListener("abort", done);
          resolve();
        };
        const timer = setTimeout(done, wait);
        globalThis.addEventListener?.("online", done);
        signal.addEventListener("abort", done);
      });
    }
    leading = false;
  };

  return {
    isLive: () => live,
    subscribe(listener: (event: LiveEvent) => void) {
      events.add(listener);
      return () => void events.delete(listener);
    },
    /** For `useSyncExternalStore`. */
    watch(watcher: () => void) {
      watchers.add(watcher);
      return () => void watchers.delete(watcher);
    },
    start() {
      if (stopper) return;
      stopper = new AbortController();
      const { signal } = stopper;
      const locks = options.locks;
      if (!locks || !options.channel) {
        void run(signal);
        return;
      }
      channel = options.channel();
      channel.onmessage = listen;
      channel.postMessage({ ask: true } satisfies Message);
      locks.request("rune-live", { signal }, () => run(signal)).catch(() => {});
    },
    stop() {
      stopper?.abort();
      stopper = undefined;
      clearTimeout(silence);
      setLive(false);
      leading = false;
      channel?.close();
      channel = undefined;
    },
  };
}

export const live = createLive({
  open: async (signal) => {
    const r = await api.http.call(() =>
      api.http.client.GET("/live", { signal, parseAs: "stream" }),
    );
    return r.ok ? (r.data as unknown as ReadableStream<Uint8Array>) : null;
  },
  locks: globalThis.navigator?.locks,
  channel:
    typeof BroadcastChannel === "undefined" ? undefined : () => new BroadcastChannel("rune-live"),
});
