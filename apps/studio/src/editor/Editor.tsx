import { X } from "lucide-react";
import { useEffect } from "react";
import { IconButton } from "../ui/primitives.tsx";
import { Canvas } from "./canvas/Canvas.tsx";
import { editorExtensions } from "./extensions.ts";
import { Inspector } from "./Inspector.tsx";
import { LeftPanel } from "./LeftPanel.tsx";
import { handleEditorKey } from "./shortcuts.ts";
import { useEditor, useEditorStore } from "./store-context.tsx";
import { TopBar } from "./TopBar.tsx";

export function Editor() {
  const store = useEditorStore();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The vector editor has its own keys; only history stays global there.
      const history = (e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase());
      if (store.getState().vectorAssetId && !history) return;
      handleEditorKey(store, e);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store]);
  const vectorAssetId = useEditor((s) => s.vectorAssetId);
  const panelId = useEditor((s) => s.panel);
  const VectorEditor = editorExtensions.vectorEditor;
  const panel = editorExtensions.panels.find((p) => p.id === panelId);
  const closePanel = () => store.getState().openPanel(null);
  return (
    <div className="editor">
      <TopBar />
      <div className="workspace">
        <LeftPanel />
        {VectorEditor && vectorAssetId ? (
          <VectorEditor
            key={vectorAssetId}
            assetId={vectorAssetId}
            onDone={() => store.getState().editVector(null)}
          />
        ) : (
          <Canvas />
        )}
        <Inspector />
        {panel ? (
          <aside
            className="extension-panel"
            aria-label={panel.title}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.defaultPrevented) closePanel();
            }}
          >
            <header className="extension-head">
              <h2>{panel.title}</h2>
              <IconButton icon={X} label={`Close ${panel.title}`} autoFocus onPress={closePanel} />
            </header>
            <panel.Component onClose={closePanel} />
          </aside>
        ) : null}
      </div>
    </div>
  );
}
