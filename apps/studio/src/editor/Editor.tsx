import { X } from "lucide-react";
import { lazy, Suspense, useEffect } from "react";
import { Region } from "../engine/Region.tsx";
import { useEnabled } from "../engine/settings.ts";
import { DevelopMount, developRoom } from "../raw/room.tsx";
import { Movable, useMoved } from "../second-window/Movable.tsx";
import { SecondWindow } from "../second-window/SecondWindow.tsx";
import { listenKeys } from "../second-window/window.ts";
import { SheetGrip } from "../touch/SheetGrip.tsx";
import { IconButton } from "../ui/primitives.tsx";
import { columnStyle, useArrangement, useRememberedPanels } from "../workspaces/arrangement.ts";
import { workspaceOf } from "../workspaces/registry.ts";
import { useWorkspaceView, workspaceView } from "../workspaces/view-state.ts";
import "../workspaces/arrangement.css";
import { Canvas } from "./canvas/Canvas.tsx";
import { allPanels, editorExtensions } from "./extensions.ts";
import { DesignDialogs } from "./generate/DesignDialogs.tsx";
import { Inspector } from "./Inspector.tsx";
import { RefusalNote } from "./inspector/RefusalNote.tsx";
import { LeftPanel } from "./LeftPanel.tsx";
import { PanelResizer } from "./PanelResizer.tsx";
import { Present } from "./Present.tsx";
import { handleProjectKey } from "./project-keys.ts";
import { ShortcutsDialog } from "./ShortcutsDialog.tsx";
import { handleEditorKey } from "./shortcuts.ts";
import { useEditor, useEditorStore } from "./store-context.tsx";
import { TopBar } from "./TopBar.tsx";

const WorkspaceDialogs = lazy(() => import("../workspaces/WorkspaceDialogs.tsx"));
const PhotoEditor = lazy(() => import("../photo/PhotoEditor.tsx"));
const CompositionWorkspace = lazy(() => import("../composition/Workspace.tsx"));

export function Editor() {
  const store = useEditorStore();
  const shortcuts = useEditor((s) => s.shortcutsOpen);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (handleProjectKey(store, e)) return;
      // The vector editor has its own keys; only history stays global there.
      const history = (e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase());
      if (store.getState().vectorAssetId && !history) return;
      // So has the photo editor, with a history of its own.
      if (store.getState().photoAssetId) return;
      // The preview window is for clicking through, not for editing.
      if (store.getState().presenting) return;
      // The composition workspace has its own keys; the page editor's stay out of it.
      if (store.getState().compositionId) return;
      if (developRoom.getState().assetId) return;
      handleEditorKey(store, e);
    };
    return listenKeys(onKey);
  }, [store]);
  const vectorAssetId = useEditor((s) => s.vectorAssetId);
  const panelId = useEditor((s) => s.panel);
  const VectorEditor = editorExtensions.vectorEditor;
  const panel = useEnabled(allPanels()).find((p) => p.id === panelId);
  // A panel switched off in Settings closes rather than waiting to come back.
  useEffect(() => {
    if (panelId && !panel) store.getState().openPanel(null);
  }, [panelId, panel, store]);
  const drawer = useEditor((s) => s.drawer);
  const presenting = useEditor((s) => s.presenting);
  const hidden = useEditor((s) => s.hidden);
  const workspace = useEditor((s) => workspaceOf(s.doc).id);
  const arrangement = useArrangement(workspace);
  const layersMoved = useMoved("layers");
  const inspectorMoved = useMoved("inspector");
  useRememberedPanels(store, workspace);
  const dialog = useWorkspaceView((v) => v.dialog);
  const closePanel = () => store.getState().openPanel(null);
  const compositionId = useEditor((s) => s.compositionId);
  // The library is opened by the tool column itself.
  const dialogs =
    dialog && dialog !== "library" ? (
      <Region name="Workspace">
        <Suspense fallback={null}>
          <WorkspaceDialogs
            name={dialog}
            onClose={() => workspaceView.setState({ dialog: null })}
          />
        </Suspense>
      </Region>
    ) : null;
  const photoAssetId = useEditor((s) => s.photoAssetId);
  if (photoAssetId) {
    return (
      <div className="editor">
        <SecondWindow />
        <Region name="Photo editor" key={photoAssetId}>
          <Suspense fallback={<p className="hint">Loading…</p>}>
            <PhotoEditor assetId={photoAssetId} />
          </Suspense>
        </Region>
      </div>
    );
  }
  if (compositionId) {
    return (
      <div className="editor">
        <Region name="Toolbar">
          <TopBar />
        </Region>
        {dialogs}
        <SecondWindow />
        <Region name="Composition" key={compositionId}>
          <Suspense fallback={<p className="hint">Loading…</p>}>
            <CompositionWorkspace compositionId={compositionId} />
          </Suspense>
        </Region>
        {panel?.film ? (
          <Region key={panel.id} name={panel.title}>
            <Suspense fallback={null}>
              <panel.Component onClose={closePanel} />
            </Suspense>
          </Region>
        ) : null}
      </div>
    );
  }
  return (
    <div className="editor">
      <DesignDialogs />
      {dialogs}
      <SecondWindow />
      <Region name="Toolbar">
        <TopBar />
      </Region>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Escape closes the drawer from anywhere inside it */}
      <div
        className="workspace"
        // The vector editor brings its own inspector in place of the page's.
        style={columnStyle(arrangement, {
          left: hidden.left || layersMoved,
          right: hidden.right || inspectorMoved || Boolean(VectorEditor && vectorAssetId),
        })}
        data-layers={arrangement.side.left}
        data-inspector={arrangement.side.right}
        data-drawer={drawer ?? undefined}
        data-hide-left={hidden.left || layersMoved ? "" : undefined}
        data-hide-right={hidden.right || inspectorMoved ? "" : undefined}
        onKeyDown={(e) => {
          if (e.key === "Escape" && drawer && !e.defaultPrevented) store.getState().closeDrawer();
        }}
      >
        <Region name="Layers">
          <Movable item="layers">
            <LeftPanel />
          </Movable>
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
          <Movable item="inspector">
            <Inspector />
          </Movable>
        </Region>
        {layersMoved ? null : <PanelResizer side="left" workspace={workspace} />}
        {vectorAssetId || inspectorMoved ? null : (
          <PanelResizer side="right" workspace={workspace} />
        )}
        {shortcuts ? (
          <ShortcutsDialog onClose={() => store.getState().showShortcuts(false)} />
        ) : null}
        <DevelopMount />
        <RefusalNote />
        {presenting ? (
          <Region name="Preview">
            <Present start={presenting} onClose={() => store.getState().present(null)} />
          </Region>
        ) : null}
        {drawer ? (
          <>
            <SheetGrip onClose={() => store.getState().closeDrawer()} />
            <button
              type="button"
              className="drawer-shade"
              aria-label="Close panel"
              onClick={() => store.getState().closeDrawer()}
            />
          </>
        ) : null}
        {panel?.full ? (
          <Region key={panel.id} name={panel.title}>
            <Suspense fallback={null}>
              <panel.Component onClose={closePanel} />
            </Suspense>
          </Region>
        ) : panel ? (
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
              <Suspense fallback={<p className="hint">Loading…</p>}>
                <panel.Component onClose={closePanel} />
              </Suspense>
            </Region>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
