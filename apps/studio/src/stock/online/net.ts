/** The only way out to the network: listed hosts, size caps, no personal data, cancellable. */
import { offered, relayed, SOURCES, type SourceId } from "./sources.ts";

export class OnlineError extends Error {
  readonly reason: "host" | "size" | "type" | "answer";

  constructor(message: string, reason: OnlineError["reason"] = "answer") {
    super(message);
    this.name = "OnlineError";
    this.reason = reason;
  }
}

const MB = 1024 * 1024;
export const LIMITS = {
  json: 8 * MB,
  preview: 2 * MB,
  svg: 512 * 1024,
  picture: 30 * MB,
  font: 10 * MB,
  light: 60 * MB,
  model: 80 * MB,
  film: 120 * MB,
  sound: 60 * MB,
  side: 16_000,
  pixels: 80_000_000,
} as const;

export interface Ask {
  signal?: AbortSignal | undefined;
  /** Longest wait for the whole answer. */
  wait?: number;
}

const busy = (status: number) =>
  status === 429 || status === 503
    ? "The source is busy. Try again later."
    : `The source answered with an error (${status}).`;

export function allowed(source: SourceId, address: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const hosts = SOURCES.find((s) => s.id === source)?.hosts ?? [];
  return hosts.some((entry) =>
    entry.endsWith("/")
      ? `${url.hostname}${url.pathname}`.startsWith(entry)
      : url.hostname === entry,
  );
}

export async function readCapped(
  response: Response,
  max: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const tooBig = () => new OnlineError("The file is too large.", "size");
  if (Number(response.headers.get("content-length") ?? 0) > max) throw tooBig();
  const reader = response.body?.getReader();
  if (!reader) {
    const whole = new Uint8Array(await response.arrayBuffer());
    if (whole.byteLength > max) throw tooBig();
    return whole;
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      void reader.cancel().catch(() => {});
      throw tooBig();
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}

export async function getBytes(
  source: SourceId,
  address: string,
  max: number,
  { signal, wait = 60_000 }: Ask = {},
  /** What the server is told to expect, where it does the asking. */
  expect: "json" | "file" = "file",
): Promise<Uint8Array<ArrayBuffer>> {
  const off = () => new OnlineError("The file is on a server that is not on the list.", "host");
  if (!allowed(source, address)) throw off();
  const from = SOURCES.find((s) => s.id === source);
  if (!from || !offered(from)) throw new OnlineError("This source is not offered here.", "host");
  signal?.throwIfAborted();
  const stop = new AbortController();
  const cancel = () => stop.abort(signal?.reason);
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(
    () => stop.abort(new OnlineError("The source took too long to answer.")),
    wait,
  );
  try {
    if (relayed(from)) {
      // Loaded here: most sources never need the server.
      const { throughServer } = await import("./relay.ts");
      return await readCapped(await throughServer(source, address, expect, stop.signal), max);
    }
    const named = from.namedAt === new URL(address).hostname;
    const response = await fetch(address, {
      signal: stop.signal,
      credentials: "omit",
      ...(named
        ? { referrer: "/Rune", referrerPolicy: "unsafe-url" as const }
        : { referrerPolicy: "no-referrer" as const }),
    });
    // A redirect may have led somewhere else.
    if (response.url && !allowed(source, response.url)) throw off();
    if (!response.ok) {
      throw new OnlineError(busy(response.status));
    }
    return await readCapped(response, max);
  } catch (error) {
    if (stop.signal.aborted) throw stop.signal.reason;
    if (error instanceof OnlineError) throw error;
    throw new OnlineError("The source could not be reached.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

export async function getJson(source: SourceId, address: string, ask: Ask = {}): Promise<unknown> {
  const bytes = await getBytes(source, address, LIMITS.json, { wait: 20_000, ...ask }, "json");
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    throw new OnlineError("The source sent an answer that could not be read.");
  }
}
