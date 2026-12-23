import type { RuneDocument } from "@rune/document";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { FrameThumb } from "../../features/projects/FrameThumb.tsx";
import "./generate.css";

interface Side {
  label: string;
  doc: RuneDocument | null;
  pageId: string;
}

function Shown({ side }: { side: Side & { doc: RuneDocument } }) {
  const urls = useAssetUrls(side.doc.assets);
  return <FrameThumb doc={side.doc} pageId={side.pageId} assetUrl={(id) => urls.get(id)} />;
}

/** The frame's own proportions, so no empty band sits under it; a web page is shown tall. */
function shape(doc: RuneDocument | null, pageId: string) {
  const size = doc?.pages[pageId]?.artboard;
  return size ? size.width / size.height : 3 / 4;
}

/** The original beside what is proposed. */
export function Compare({ sides }: { sides: readonly Side[] }) {
  return (
    <div className="gen-compare">
      {sides.map((side) => (
        <figure key={side.label}>
          <span className="gen-thumb" style={{ aspectRatio: shape(side.doc, side.pageId) }}>
            {side.doc ? <Shown side={{ ...side, doc: side.doc }} /> : null}
          </span>
          <figcaption>{side.label}</figcaption>
        </figure>
      ))}
    </div>
  );
}
