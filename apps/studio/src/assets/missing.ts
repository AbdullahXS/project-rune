/** Files a project names that are not on this device. */
import { type Asset, assetFiles } from "@rune/document";
import { useCallback, useEffect, useRef, useState } from "react";
import { getPlatform } from "../platform/index.ts";
import type { BlobStore } from "../platform/types.ts";

/** Which of these files are not here. */
export async function notHere(
  hashes: Iterable<string>,
  blobs: Pick<BlobStore, "has"> = getPlatform().blobs,
): Promise<Set<string>> {
  const missing = new Set<string>();
  const all = [...new Set(hashes)];
  for (let i = 0; i < all.length; i += 50) {
    const part = all.slice(i, i + 50);
    const here = await Promise.all(part.map((sha) => blobs.has(sha)));
    part.forEach((sha, n) => {
      if (!here[n]) missing.add(sha);
    });
  }
  return missing;
}

const AGAIN = 20_000;

/** Looked up once for each file; those missing are asked for again, as they may still arrive. */
export function useMissing(assets: Readonly<Record<string, Asset>>) {
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const [ready, setReady] = useState(false);
  const here = useRef(new Set<string>());
  const latest = useRef(assets);
  latest.current = assets;

  const check = useCallback(async () => {
    const files = Object.values(latest.current).flatMap((a) => assetFiles(a).map((f) => f.sha256));
    const ask = files.filter((sha) => !here.current.has(sha));
    const gone = await notHere(ask);
    for (const sha of ask) if (!gone.has(sha)) here.current.add(sha);
    setMissing((old) =>
      old.size === gone.size && [...gone].every((s) => old.has(s)) ? old : gone,
    );
    setReady(true);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: new assets are looked up
  useEffect(() => void check(), [check, assets]);
  useEffect(() => {
    if (missing.size === 0) return;
    const timer = setInterval(() => void check(), AGAIN);
    return () => clearInterval(timer);
  }, [check, missing]);
  /** After a file has been put back or taken away. */
  const again = useCallback(() => {
    here.current.clear();
    return check();
  }, [check]);
  return { missing, ready, again };
}
