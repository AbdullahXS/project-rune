/** Over one frame of the canvas: baseline grid, links between boxes and the cells of a table. */
import { baselineOf } from "@rune/document";
import { useEditor } from "../store-context.tsx";
import { FlowLayer } from "./FlowLayer.tsx";
import { useEditorial } from "./state.ts";
import { TableLayer } from "./TableLayer.tsx";
import "./editorial.css";

export interface LayerProps {
  pageId: string;
  w: number;
  h: number;
  scale: number;
  frame: Document | undefined;
}

function BaselineLayer({ pageId, w, h }: LayerProps) {
  const shown = useEditor((s) => s.layoutGrid);
  const grid = useEditor((s) => baselineOf(s.doc, pageId));
  if (!shown || !grid) return null;
  return (
    <div
      className="baseline-grid"
      data-testid="baseline-grid"
      aria-hidden
      style={{
        width: w,
        height: Math.max(0, h - grid.start + 1),
        top: grid.start - 1,
        backgroundSize: `100% ${grid.step}px`,
      }}
    />
  );
}

export function EditorialLayer(props: LayerProps & { still: boolean }) {
  const table = useEditorial((s) => s.cells !== null);
  const current = useEditor((s) => s.activePageId === props.pageId);
  const sheet = useEditor((s) => Boolean(s.doc.pages[props.pageId]?.artboard));
  return (
    <>
      <BaselineLayer {...props} />
      {props.still && sheet ? <FlowLayer {...props} /> : null}
      {props.still && table && current ? <TableLayer {...props} /> : null}
    </>
  );
}
