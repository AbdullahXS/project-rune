import { gridFor } from "../geometry/measure.ts";
import { useEditor } from "../store-context.tsx";

/** The layout grid over one frame: its own, or one that suits its width. */
export function GridLayer({ pageId, w, h }: { pageId: string; w: number; h: number }) {
  const shown = useEditor((s) => s.layoutGrid);
  const saved = useEditor((s) => s.doc.pages[pageId]?.grid);
  if (!shown) return null;
  const grid = saved ?? gridFor(w);
  return (
    <div
      className="layout-grid"
      data-testid="layout-grid"
      aria-hidden
      style={{
        width: w,
        height: h,
        padding: `0 ${grid.margin}px`,
        gap: grid.gutter,
        gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`,
      }}
    >
      {Array.from({ length: grid.columns }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: identical columns
        <span key={i} />
      ))}
    </div>
  );
}
