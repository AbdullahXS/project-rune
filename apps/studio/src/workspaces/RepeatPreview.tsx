/** The artboard repeated edge to edge, to look for seams. */
import { useCallback, useState } from "react";
import { useEditor } from "../editor/store-context.tsx";
import { useAssetUrls } from "../features/assets/asset-urls.ts";
import { frameSize } from "../features/projects/doc-html.ts";
import { FrameThumb } from "../features/projects/FrameThumb.tsx";
import { Button, Dialog, Segmented } from "../ui/primitives.tsx";

type Count = "2" | "3" | "4";

export function RepeatPreview({ onClose }: { onClose: () => void }) {
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const urls = useAssetUrls(doc.assets);
  const assetUrl = useCallback((id: string) => urls.get(id), [urls]);
  const [count, setCount] = useState<Count>("3");
  const n = Number(count);
  const { width, height } = frameSize(doc, pageId);
  return (
    <Dialog title="Repeat preview" isOpen onOpenChange={(o) => !o && onClose()} wide>
      <div className="ws-repeat-box">
        <div
          className="ws-repeat"
          role="img"
          aria-label={`${doc.pages[pageId]?.name ?? "Artboard"} repeated ${n} by ${n}`}
          style={{
            gridTemplateColumns: `repeat(${n}, 1fr)`,
            aspectRatio: `${width} / ${height}`,
            // Whole pixels for every tile, or the rounding looks like a seam.
            width: `round(down, min(100%, calc(62vh * ${width / height})), ${n * 4}px)`,
          }}
        >
          {Array.from({ length: n * n }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: identical tiles
            <FrameThumb key={i} doc={doc} pageId={pageId} assetUrl={assetUrl} />
          ))}
        </div>
      </div>
      <div className="dialog-actions">
        <Segmented<Count>
          label="Repeats"
          value={count}
          onChange={setCount}
          options={[
            { id: "2", label: "2 × 2" },
            { id: "3", label: "3 × 3" },
            { id: "4", label: "4 × 4" },
          ]}
        />
        <Button variant="primary" onPress={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}
