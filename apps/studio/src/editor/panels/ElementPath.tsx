/** Where the selected element sits; each step selects that container. */
import type { RuneNode } from "@rune/document";
import { ChevronRight } from "lucide-react";
import { Fragment } from "react";
import { nodeLabel } from "../node-meta.tsx";
import { viewRootId } from "../selection.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";

/** More than this does not fit; the nearest ones matter most. */
const MOST = 3;

export function ElementPath({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const nodes = useEditor((s) => s.doc.nodes);
  const root = useEditor(viewRootId);
  const mode = useEditor((s) => s.mode);
  const above: RuneNode[] = [];
  for (let at = nodes[node.parentId ?? ""]; at && at.id !== root; at = nodes[at.parentId ?? ""])
    above.unshift(at);
  if (above.length === 0) return null;
  return (
    <nav className="path" aria-label="Inside">
      {above.length > MOST ? <span aria-hidden>…</span> : null}
      {above.slice(-MOST).map((n, i) => (
        <Fragment key={n.id}>
          {i > 0 || above.length > MOST ? (
            <ChevronRight size={11} strokeWidth={1.5} aria-hidden />
          ) : null}
          <button
            type="button"
            aria-label={`Select ${nodeLabel(n, mode)} around it`}
            onClick={() => store.getState().select(n.id)}
          >
            {nodeLabel(n, mode)}
          </button>
        </Fragment>
      ))}
    </nav>
  );
}
