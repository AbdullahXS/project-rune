import { Download } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import { LeftPanel } from "../editor/LeftPanel.tsx";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { Region } from "../engine/Region.tsx";
import { Movable, useMoved } from "../second-window/Movable.tsx";
import { listenKeys } from "../second-window/window.ts";
import { SheetGrip } from "../touch/SheetGrip.tsx";
import { Button } from "../ui/primitives.tsx";
import { areaStyle, useArrangement } from "../workspaces/arrangement.ts";
import { workspaceOf } from "../workspaces/registry.ts";
import { CompInspector } from "./CompInspector.tsx";
import { SessionContext } from "./context.tsx";
import { ExportDialog } from "./export/ExportDialog.tsx";
import { ExportsButton, useDock } from "./export/ExportsButton.tsx";
import { sweepFilms } from "./export/file.ts";
import { setPlaying } from "./export/manners.ts";
import { AnglesView } from "./film/AnglesView.tsx";
import { drag } from "./gesture.ts";
import { InsertMenu } from "./InsertMenu.tsx";
import { LayerColumn } from "./LayerColumn.tsx";
import { setOpenSession } from "./open-session.ts";
import { PresetPanel } from "./presets/PresetPanel.tsx";
import { Stage } from "./Stage.tsx";
import { freeView, sceneAt } from "./scene/look.ts";
import { createSession } from "./session.ts";
import { handleCompKey } from "./shortcuts.ts";
import { Timeline } from "./Timeline.tsx";
import "./composition.css";

const HEIGHT_KEY = "rune.timeline-height";
/** In 3D the view needs the room, and a scene is one layer: its own height, and a lower one. */
const heightKey = (threeD: boolean) => (threeD ? `${HEIGHT_KEY}-3d` : HEIGHT_KEY);

function storedHeight(threeD: boolean): number {
  const usual = threeD ? 24 : 42;
  try {
    const v = Number(localStorage.getItem(heightKey(threeD)));
    return v >= 15 && v <= 80 ? v : usual;
  } catch {
    return usual;
  }
}

export default function CompositionWorkspace({ compositionId }: { compositionId: string }) {
  const editor = useEditorStore();
  const session = useMemo(() => createSession(editor, compositionId), [editor, compositionId]);
  const comp = useEditor((s) => s.doc.compositions?.[compositionId]);
  const drawer = useEditor((s) => s.drawer);
  const hidden = useEditor((s) => s.hidden);
  const workspace = useEditor((s) => workspaceOf(s.doc).id);
  const arrangement = useArrangement(workspace);
  const threeD = workspace === "three-d";
  const [exporting, setExporting] = useState(false);
  const panel = useStore(session.view, (s) => s.panel);
  const [height, setHeight] = useState(() => storedHeight(threeD));
  const layersMoved = useMoved("layers");
  const inspectorMoved = useMoved("inspector");
  const timelineMoved = useMoved("timeline");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const state = editor.getState();
      if (e.key === "Escape" && state.drawer) return state.closeDrawer();
      if ((e.ctrlKey || e.metaKey) && e.code === "Backslash") {
        e.preventDefault();
        return state.togglePanel("both");
      }
      handleCompKey(session, e);
    };
    // Registered after the store's own flush, so a drag open at closing time is saved too.
    const settle = () => {
      session.settle();
      void editor.getState().flush();
    };
    const unlisten = listenKeys(onKey);
    window.addEventListener("pagehide", settle);
    return () => {
      unlisten();
      window.removeEventListener("pagehide", settle);
      session.settle();
    };
  }, [editor, session]);

  useEffect(() => setOpenSession(session), [session]);

  useDock();
  useEffect(() => {
    void sweepFilms().catch(() => {});
    const off = session.view.subscribe((s) => setPlaying(s.playing));
    return () => {
      off();
      setPlaying(false);
    };
  }, [session]);

  // A 3D project opens where one can walk around in it, with its floor. A camera that moves is what
  // the scene is about, so then its picture comes first.
  useEffect(() => {
    if (!threeD) return;
    const scene = sceneAt(session);
    const own = editor.getState().doc.scenes?.[scene?.props.sceneId ?? ""];
    const camera = own?.objects[scene?.props.cameraId ?? ""];
    const still = !camera?.position.keys && !camera?.rotation.keys;
    if (!scene) return;
    const view = session.view.getState();
    if (!view.layers.length) view.selectLayers([scene.id]);
    if (still) view.set({ orbit: freeView(session) });
  }, [threeD, session, editor]);

  // Layers that an undo or another device took away are no longer picked.
  useEffect(() => {
    if (!comp) return;
    const view = session.view.getState();
    const kept = view.layers.filter((id) => comp.layers[id]);
    if (kept.length !== view.layers.length) view.selectLayers(kept);
    const keys = view.keys.filter((k) => comp.layers[k.layerId]);
    if (keys.length !== view.keys.length) view.set({ keys });
    if (view.time >= comp.duration) view.setTime(Math.max(0, comp.duration - 1 / comp.fps));
  }, [comp, session]);

  const resize = (e: ReactPointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.parentElement?.getBoundingClientRect();
    if (!box) return;
    e.preventDefault();
    drag(e, {
      move(ev) {
        setHeight(Math.min(75, Math.max(18, ((box.bottom - ev.clientY) / box.height) * 100)));
      },
      end: () => {},
    });
  };
  useEffect(() => {
    try {
      localStorage.setItem(heightKey(threeD), String(Math.round(height)));
    } catch {
      // A convenience only.
    }
  }, [height, threeD]);

  if (!comp) return null;
  return (
    <SessionContext.Provider value={session}>
      <div
        className="workspace comp-ws"
        data-drawer={drawer ?? undefined}
        data-hide-left={hidden.left || layersMoved ? "" : undefined}
        data-hide-right={hidden.right || inspectorMoved ? "" : undefined}
        data-no-timeline={timelineMoved ? "" : undefined}
        data-layers={arrangement.side.left}
        data-inspector={arrangement.side.right}
        style={
          { "--comp-timeline": `${height}%`, ...areaStyle(arrangement) } as React.CSSProperties
        }
      >
        <Region name="Layers">
          <Movable item="layers">
            <LeftPanel />
          </Movable>
        </Region>
        <Region name="Stage">
          <div className="comp-centre">
            <div className="comp-bar">
              <InsertMenu />
              <span className="comp-title">{comp.name}</span>
              <span className="comp-meta">
                {`${comp.width} × ${comp.height} · ${comp.fps} fps`}
              </span>
              <ExportsButton />
              <Button variant="primary" onPress={() => setExporting(true)} aria-label="Export">
                <Download size={15} aria-hidden />
                <span className="comp-wide">Export</span>
              </Button>
            </div>
            <div className="comp-work">
              <LayerColumn />
              <Stage />
            </div>
            <AnglesView />
          </div>
        </Region>
        <Region name="Inspector">
          <Movable item="inspector">
            {panel === "presets" ? <PresetPanel /> : <CompInspector />}
          </Movable>
        </Region>
        {/* biome-ignore lint/a11y/useSemanticElements: a draggable divider, not a rule */}
        <div
          className="comp-split"
          role="separator"
          tabIndex={0}
          aria-label="Timeline height"
          aria-orientation="horizontal"
          aria-valuenow={Math.round(height)}
          aria-valuemin={18}
          aria-valuemax={75}
          onPointerDown={resize}
          onKeyDown={(e) => {
            const by = e.key === "ArrowUp" ? 4 : e.key === "ArrowDown" ? -4 : 0;
            if (!by) return;
            e.preventDefault();
            e.stopPropagation();
            setHeight((h) => Math.min(75, Math.max(18, h + by)));
          }}
        />
        <Region name="Timeline">
          <Movable item="timeline">
            <Timeline />
          </Movable>
        </Region>
        {drawer ? (
          <>
            <SheetGrip onClose={() => editor.getState().closeDrawer()} />
            <button
              type="button"
              className="drawer-shade"
              aria-label="Close panel"
              onClick={() => editor.getState().closeDrawer()}
            />
          </>
        ) : null}
        {exporting ? <ExportDialog onClose={() => setExporting(false)} /> : null}
      </div>
    </SessionContext.Provider>
  );
}
