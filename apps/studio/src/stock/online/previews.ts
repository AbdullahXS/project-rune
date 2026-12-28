/**
 * Previews of one search: fetched once, checked like a download, a few at a time, and given up
 * together when the search goes.
 */
import { useEffect, useState } from "react";
import { checkPicture, checkSvg } from "./check.ts";
import { fontFile } from "./fontsource.ts";
import { getBytes, LIMITS } from "./net.ts";
import type { Result } from "./types.ts";

const AT_ONCE = 4;

export type Previews = (result: Result) => Promise<Blob>;

export async function previewBlob(result: Result, signal: AbortSignal): Promise<Blob> {
  const { source, preview } = result;
  if (result.kind === "font") {
    const address = await fontFile(result.id, { signal });
    return new Blob([await getBytes(source, address, LIMITS.font, { signal })]);
  }
  if (!preview) throw new Error("No preview");
  const bytes = await getBytes(source, preview, LIMITS.preview, { signal });
  if (result.kind === "icon") return new Blob([checkSvg(bytes)], { type: "image/svg+xml" });
  return new Blob([bytes], { type: checkPicture(bytes) });
}

export function createPreviews(signal: AbortSignal): Previews {
  let busy = 0;
  const waiting: (() => void)[] = [];
  const made = new Map<string, Promise<Blob>>();
  const inTurn = async (result: Result) => {
    while (busy >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
    busy++;
    try {
      signal.throwIfAborted();
      return await previewBlob(result, signal);
    } finally {
      busy--;
      waiting.shift()?.();
    }
  };
  return (result) => {
    const key = `${result.source}:${result.id}`;
    const known = made.get(key);
    if (known) return known;
    const next = inTurn(result);
    made.set(key, next);
    // A failure may be passing: the next time it is asked again.
    next.catch(() => made.delete(key));
    return next;
  };
}

/** The previews of the search named by `key`; null until the search is on screen. */
export function usePreviews(key: string): Previews | null {
  const [previews, setPreviews] = useState<Previews | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new search fetches anew
  useEffect(() => {
    const stop = new AbortController();
    setPreviews(() => createPreviews(stop.signal));
    return () => stop.abort();
  }, [key]);
  return previews;
}
