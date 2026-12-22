import { useEffect } from "react";
import { Canvas } from "./canvas/Canvas.tsx";
import { Inspector } from "./Inspector.tsx";
import { LeftPanel } from "./LeftPanel.tsx";
import { handleEditorKey } from "./shortcuts.ts";
import { useEditorStore } from "./store-context.tsx";
import { TopBar } from "./TopBar.tsx";

export function Editor() {
  const store = useEditorStore();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => void handleEditorKey(store, e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store]);
  return (
    <div className="editor">
      <TopBar />
      <div className="workspace">
        <LeftPanel />
        <Canvas />
        <Inspector />
      </div>
    </div>
  );
}
