/** A snapshot's document, checked, with object URLs for the files it refers to. */
import { isMediaAsset, loadDocument, type RuneDocument } from "@rune/document";
import { useEffect, useRef, useState } from "react";

export type AssetFetch = (sha256: string) => Promise<Blob | ArrayBuffer | null>;

export interface Snapshot {
  doc: RuneDocument | null;
  problem: string | null;
  assetUrl: (assetId: string) => string | undefined;
}

export function useSnapshot(raw: unknown, fetchAsset: AssetFetch): Snapshot {
  const [state, setState] = useState<Snapshot>({
    doc: null,
    problem: null,
    assetUrl: () => undefined,
  });
  // The fetcher is a fresh closure on every render; only a new document reloads.
  const fetcher = useRef(fetchAsset);
  fetcher.current = fetchAsset;

  useEffect(() => {
    if (!raw) return;
    let cancelled = false;
    const made: string[] = [];
    void (async () => {
      const loaded = loadDocument(raw);
      if (!loaded.ok) {
        return setState((s) => ({ ...s, problem: "This design couldn't be read." }));
      }
      const urls = new Map<string, string>();
      for (const asset of Object.values(loaded.doc.assets)) {
        // Pages never show footage or sound.
        if (asset.kind === "vector" || isMediaAsset(asset)) continue;
        const blob = await fetcher.current(asset.storage.sha256).catch(() => null);
        if (cancelled) return;
        if (!blob) continue;
        const url = URL.createObjectURL(new Blob([blob], { type: asset.storage.mime }));
        made.push(url);
        urls.set(asset.id, url);
      }
      setState({ doc: loaded.doc, problem: null, assetUrl: (id) => urls.get(id) });
    })();
    return () => {
      cancelled = true;
      for (const url of made) URL.revokeObjectURL(url);
    };
  }, [raw]);
  return state;
}
