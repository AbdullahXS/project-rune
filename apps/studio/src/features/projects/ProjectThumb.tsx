/** A project's own frames as its thumbnail, read from local storage once it scrolls into view. */
import { loadDocument, outputPages, type RuneDocument } from "@rune/document";
import { useCallback, useEffect, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { getPlatform } from "../../platform/index.ts";
import { filmWorkspace } from "../../workspaces/setup.ts";
import { useAssetUrls } from "../assets/asset-urls.ts";
import { FilmThumb } from "./FilmThumb.tsx";
import { FrameThumb } from "./FrameThumb.tsx";
import { useSeen } from "./use-seen.ts";

function Frames({ doc }: { doc: RuneDocument }) {
  const urls = useAssetUrls(doc.assets);
  const assetUrl = useCallback((id: string) => urls.get(id), [urls]);
  const stored = Object.values(doc.assets).some((a) => "storage" in a);
  if (filmWorkspace(doc.meta.workspace ?? "") && Object.keys(doc.compositions ?? {}).length) {
    return <FilmThumb doc={doc} />;
  }
  // App kits are recognised by their screens side by side; everything else by its first page.
  const pages = outputPages(doc).slice(0, doc.meta.kind === "ui" ? 3 : 1);
  return pages.map((pageId) => (
    <FrameThumb key={pageId} doc={doc} pageId={pageId} assetUrl={stored ? assetUrl : undefined} />
  ));
}

export function ProjectThumb({ id, updatedAt }: { id: string; updatedAt: string }) {
  const [ref, seen] = useSeen<HTMLSpanElement>();
  const [doc, setDoc] = useState<RuneDocument | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a saved change renews the picture
  useEffect(() => {
    if (!seen) return;
    let live = true;
    getPlatform()
      .projects.get(id)
      .then((stored) => {
        const loaded = loadDocument(stored);
        if (live && loaded.ok) setDoc(loaded.doc);
      })
      .catch((error) => reportError(error, "thumbnail"));
    return () => {
      live = false;
    };
  }, [seen, id, updatedAt]);
  return (
    <span ref={ref} className="home-thumb" aria-hidden>
      {doc ? <Frames doc={doc} /> : null}
    </span>
  );
}
