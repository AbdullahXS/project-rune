import type { RuneDocument } from "@rune/document";
import { useEffect, useRef, useState } from "react";
import { getPlatform } from "../../platform/index.ts";

export type AssetUrls = ReadonlyMap<string, string>;

/**
 * Object URLs for the document's images and fonts, keyed by asset id. URLs are made once per
 * stored file and revoked only when the owner unmounts, so undo never points at a dead URL.
 */
export function useAssetUrls(assets: RuneDocument["assets"]): AssetUrls {
  const bySha = useRef(new Map<string, string>());
  const [loaded, setLoaded] = useState(0);
  const [urls, setUrls] = useState<AssetUrls>(() => new Map());

  useEffect(() => {
    let cancelled = false;
    const cache = bySha.current;
    const missing = Object.values(assets).flatMap((a) =>
      a.kind !== "vector" && !cache.has(a.storage.sha256) ? [a.storage] : [],
    );
    if (missing.length === 0) return;
    void (async () => {
      let added = 0;
      for (const storage of missing) {
        const blob = await getPlatform().blobs.get(storage.sha256);
        if (cancelled) return;
        if (!blob || cache.has(storage.sha256)) continue;
        const url = URL.createObjectURL(
          new Blob([blob.bytes as Uint8Array<ArrayBuffer>], { type: storage.mime }),
        );
        cache.set(storage.sha256, url);
        added++;
      }
      if (added > 0) setLoaded((n) => n + added);
    })();
    return () => {
      cancelled = true;
    };
  }, [assets]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `loaded` signals that the URL cache grew
  useEffect(() => {
    const next = new Map<string, string>();
    for (const a of Object.values(assets)) {
      if (a.kind === "vector") continue;
      const url = bySha.current.get(a.storage.sha256);
      if (url) next.set(a.id, url);
    }
    setUrls((prev) =>
      prev.size === next.size && [...next].every(([k, v]) => prev.get(k) === v) ? prev : next,
    );
  }, [assets, loaded]);

  useEffect(() => {
    const cache = bySha.current;
    return () => {
      for (const url of cache.values()) URL.revokeObjectURL(url);
      cache.clear();
    };
  }, []);

  return urls;
}
