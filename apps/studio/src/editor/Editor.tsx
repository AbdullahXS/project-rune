import { X } from "lucide-react";
import { lazy, Suspense, useEffect } from "react";
import { Region } from "../engine/Region.tsx";
import { useEnabled } from "../engine/settings.ts";
import { IconButton } from "../ui/primitives.tsx";
import { Canvas } from "./canvas/Canvas.tsx";
import { editorExtensions } from "./extensions.ts";
import { DesignDialogs } from "./generate/DesignDialogs.tsx";
import { Inspector } from "./Inspector.tsx";
import { LeftPanel } from "./LeftPanel.tsx";
import { PanelResizer, usePanelWidths } from "./PanelResizer.tsx";
import { Present } from "./Present.tsx";
import { ShortcutsDialog } from "./ShortcutsDialog.tsx";
import { handleEditorKey } from "./shortcuts.ts";
import { useEditor, useEditorStore } from "./store-context.tsx";
import { TopBar } from "./TopBar.tsx";

const CompositionWorkspace = lazy(() => import("../composition/Workspace.tsx"));

export function Editor() {
  const store = useEditorStore();
  const shortcuts = useEditor((s) => s.shortcutsOpen);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The vector editor has its own keys; only history stays global there.
      const history = (e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase());
      if (store.getState().vectorAssetId && !history) return;
      // The preview window is for clicking through, not for editing.
      if (store.getState().presenting) return;
      // The composition workspace has its own keys; the page editor's stay out of it.
      if (store.getState().compositionId) return;
      handleEditorKey(store, e);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store]);
  const vectorAssetId = useEditor((s) => s.vectorAssetId);
  const panelId = useEditor((s) => s.panel);
  const VectorEditor = editorExtensions.vectorEditor;
  const panel = useEnabled(editorExtensions.panels).find((p) => p.id === panelId);
  // A panel switched off in Settings closes rather than waiting to come back.
  useEffect(() => {
    if (panelId && !panel) store.getState().openPanel(null);
  }, [panelId, panel, store]);
  const drawer = useEditor((s) => s.drawer);
  const presenting = useEditor((s) => s.presenting);
  const hidden = useEditor((s) => s.hidden);
  const widths = usePanelWidths();
  const closePanel = () => store.getState().openPanel(null);
  const compositionId = useEditor((s) => s.compositionId);
  if (compositionId) {
    return (
      <div className="editor">
        <Region name="Toolbar">
          <TopBar />
        </Region>
        <Region name="Composition" key={compositionId}>
          <Suspense fallback={<p className="hint">Loading…</p>}>
            <CompositionWorkspace compositionId={compositionId} />
          </Suspense>
        </Region>
      </div>
    );
  }
  return (
    <div className="editor">
      <DesignDialogs />
      <Region name="Toolbar">
        <TopBar />
      </Region>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Escape closes the drawer from anywhere inside it */}
      <div
        className="workspace"
        style={widths}
        data-drawer={drawer ?? undefined}
        data-hide-left={hidden.left ? "" : undefined}
        data-hide-right={hidden.right ? "" : undefined}
        onKeyDown={(e) => {
          if (e.key === "Escape" && drawer && !e.defaultPrevented) store.getState().closeDrawer();
        }}
      >
        <Region name="Layers">
          <LeftPanel />
        </Region>
        <Region name="Canvas" key={vectorAssetId ?? "canvas"}>
          {VectorEditor && vectorAssetId ? (
            <VectorEditor
              key={vectorAssetId}
              assetId={vectorAssetId}
              onDone={() => store.getState().editVector(null)}
            />
          ) : (
            <Canvas />
          )}
        </Region>
        <Region name="Inspector">
          <Inspector />
        </Region>
        <PanelResizer side="left" />
        <PanelResizer side="right" />
        {shortcuts ? (
          <ShortcutsDialog onClose={() => store.getState().showShortcuts(false)} />
        ) : null}
        {presenting ? (
          <Region name="Preview">
            <Present start={presenting} onClose={() => store.getState().present(null)} />
          </Region>
        ) : null}
        {drawer ? (
          <button
            type="button"
            className="drawer-shade"
            aria-label="Close panel"
            onClick={() => store.getState().closeDrawer()}
          />
        ) : null}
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
            <Region key={panel.id} name={panel.title}>
              <panel.Component onClose={closePanel} />
            </Region>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
