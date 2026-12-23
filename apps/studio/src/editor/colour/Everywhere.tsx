/** What a design-system colour reaches while it is being changed. */
import type { RuneDocument } from "@rune/document";
import { analyze } from "@rune/quality";
import { TriangleAlert } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { ElementPreview } from "../inspector/ElementPreview.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { usersOf } from "./token-colour.ts";

const SHOWN = 6;
const NOTHING = {};

const lowContrast = (doc: RuneDocument, pageId: string) =>
  analyze(doc, { pageIds: [pageId] }).filter((f) => f.rule === "contrast" && f.nodeId);

/** Nodes on the open page, so that they can be shown live. */
function onPage(doc: RuneDocument, pageId: string, ids: readonly string[]): string[] {
  const root = doc.pages[pageId]?.rootId;
  return ids.filter((id) => {
    let at = doc.nodes[id];
    if (at?.type === "root") return false;
    while (at?.parentId) at = doc.nodes[at.parentId];
    return at !== undefined && at.id === root;
  });
}

export function Everywhere({ path }: { path: string }) {
  const store = useEditorStore();
  const doc = useDeferredValue(useEditor((s) => s.doc));
  const pageId = useEditor((s) => s.activePageId);
  const { nodes, count } = useMemo(() => usersOf(doc, path), [doc, path]);
  const here = onPage(doc, pageId, nodes).slice(0, SHOWN);
  const [low, setLow] = useState<ReturnType<typeof lowContrast>>([]);
  // Checking the whole project takes a moment, so it waits for a pause in the drag.
  useEffect(() => {
    const timer = setTimeout(() => setLow(lowContrast(doc, pageId)), 150);
    return () => clearTimeout(timer);
  }, [doc, pageId]);

  return (
    <section className="cp-users" aria-label="Used by">
      <header className="cp-caption">
        <span>
          Used by {count} {count === 1 ? "element" : "elements"}
        </span>
        {low.length > 0 ? (
          <button
            type="button"
            className="cp-low"
            title="Show the first one"
            onClick={() => {
              const id = low[0]?.nodeId;
              if (id) store.getState().select(id);
            }}
          >
            <TriangleAlert size={12} strokeWidth={1.5} aria-hidden />
            {low.length} hard to read
          </button>
        ) : null}
      </header>
      {here.length > 0 ? (
        <div className="cp-previews">
          {here.map((id) => (
            <ElementPreview key={id} nodeId={id} look={NOTHING} height={44} />
          ))}
        </div>
      ) : null}
    </section>
  );
}
