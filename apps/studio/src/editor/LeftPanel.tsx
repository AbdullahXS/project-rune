import { FileText, Palette } from "lucide-react";
import { useState } from "react";
import { Button } from "../ui/primitives.tsx";
import { DnaDrawer } from "./dna/DnaDrawer.tsx";
import { LayerTree } from "./layers/LayerTree.tsx";
import { useEditor, useEditorStore } from "./store-context.tsx";

export function LeftPanel() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const mode = useEditor((s) => s.mode);
  const [showLayers, setShowLayers] = useState(false);
  const [dnaOpen, setDnaOpen] = useState(false);
  const layersVisible = mode === "advanced" || showLayers;
  return (
    <aside className="panel panel-left" aria-label="Pages and layers">
      <section className="panel-section">
        <Button onPress={() => setDnaOpen((v) => !v)} aria-expanded={dnaOpen}>
          <Palette size={14} aria-hidden /> Design system
        </Button>
        {dnaOpen ? <DnaDrawer onClose={() => setDnaOpen(false)} /> : null}
      </section>
      <section className="panel-section">
        <h2 className="panel-title">Pages</h2>
        <ul
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 1,
            listStyle: "none",
            margin: 0,
            padding: 0,
          }}
        >
          {doc.pageOrder.map((id) => {
            const page = doc.pages[id];
            if (!page) return null;
            return (
              <li key={id}>
                <button
                  type="button"
                  className="list-item"
                  aria-current={id === pageId ? "page" : undefined}
                  onClick={() => store.getState().setActivePage(id)}
                >
                  <FileText size={14} strokeWidth={1.75} className="tree-icon" aria-hidden />
                  <span className="tree-label">{page.name}</span>
                  <span className="muted" style={{ fontSize: 11 }}>
                    /{page.slug}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="panel-section" style={{ borderBottom: 0 }}>
        <h2 className="panel-title">
          Layers
          {mode === "guided" ? (
            <Button
              variant="ghost"
              onPress={() => setShowLayers((v) => !v)}
              className=""
              aria-expanded={showLayers}
            >
              {showLayers ? "Hide" : "Show"}
            </Button>
          ) : null}
        </h2>
        {layersVisible ? (
          <LayerTree />
        ) : (
          <p className="hint">Click anything on the page to edit it.</p>
        )}
      </section>
    </aside>
  );
}
