import { useCallback } from "react";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { FrameThumb } from "../../features/projects/FrameThumb.tsx";
import { useSettled } from "../panels/view.ts";
import { useEditor } from "../store-context.tsx";

/** Pictures of pages follow the design once it rests, never while someone is typing. */
export function PagePicture({ pageId }: { pageId: string }) {
  const doc = useSettled(
    useEditor((s) => s.doc),
    700,
  );
  const urls = useAssetUrls(doc.assets);
  const assetUrl = useCallback((id: string) => urls.get(id), [urls]);
  const stored = Object.values(doc.assets).some((a) => "storage" in a);
  if (!doc.pages[pageId]) return null;
  return (
    <FrameThumb
      doc={doc}
      pageId={pageId}
      className="page-picture"
      assetUrl={stored ? assetUrl : undefined}
    />
  );
}
