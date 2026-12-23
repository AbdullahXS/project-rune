import { isMediaAsset, type RuneDocument } from "@rune/document";
import { useEffect, useRef, useState } from "react";
import { getPlatform } from "../../platform/index.ts";

export type AssetUrls = ReadonlyMap<string, string>;

/**
 * Object URLs for the document's stored files, keyed by asset id. URLs are made once per
 * stored file and revoked only when the owner unmounts, so undo never points at a dead URL.
 * Footage and sound get none: pages never show them, and they are far too large to read whole.
 */
export function useAssetUrls(assets: RuneDocument["assets"]): AssetUrls {
  const bySha = useRef(new Map<string, string>());
  const [loaded, setLoaded] = useState(0);
  const [urls, setUrls] = useState<AssetUrls>(() => new Map());

  useEffect(() => {
    let cancelled = false;
    const cache = bySha.current;
    const missing = Object.values(assets).flatMap((a) =>
      "storage" in a && !isMediaAsset(a) && !cache.has(a.storage.sha256) ? [a.storage] : [],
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
    setUrls((prev) => {
      const next = new Map<string, string>();
      for (const a of Object.values(assets)) {
        if (!("storage" in a) || isMediaAsset(a)) continue;
        // While a changed picture is read, the one it replaces stays in view.
        const url =
          bySha.current.get(a.storage.sha256) ??
          (a.kind === "image" ? (prev.get(a.id) ?? prev.get(a.edit?.source ?? "")) : undefined);
        if (url) next.set(a.id, url);
      }
      return prev.size === next.size && [...next].every(([k, v]) => prev.get(k) === v)
        ? prev
        : next;
    });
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
