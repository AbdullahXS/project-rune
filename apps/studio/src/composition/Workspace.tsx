import { Download } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import { LeftPanel } from "../editor/LeftPanel.tsx";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { Region } from "../engine/Region.tsx";
import { Button } from "../ui/primitives.tsx";
import { areaStyle, useArrangement } from "../workspaces/arrangement.ts";
import { workspaceOf } from "../workspaces/registry.ts";
import { CompInspector } from "./CompInspector.tsx";
import { SessionContext } from "./context.tsx";
import { ExportDialog } from "./ExportDialog.tsx";
import { drag } from "./gesture.ts";
import { InsertMenu } from "./InsertMenu.tsx";
import { LayerColumn } from "./LayerColumn.tsx";
import { PresetPanel } from "./presets/PresetPanel.tsx";
import { Stage } from "./Stage.tsx";
import { createSession } from "./session.ts";
import { handleCompKey } from "./shortcuts.ts";
import { Timeline } from "./Timeline.tsx";
import "./composition.css";

const HEIGHT_KEY = "rune.timeline-height";

function storedHeight(): number {
  try {
    const v = Number(localStorage.getItem(HEIGHT_KEY));
    return v >= 15 && v <= 80 ? v : 42;
  } catch {
    return 42;
  }
}

export default function CompositionWorkspace({ compositionId }: { compositionId: string }) {
  const editor = useEditorStore();
  const session = useMemo(() => createSession(editor, compositionId), [editor, compositionId]);
  const comp = useEditor((s) => s.doc.compositions?.[compositionId]);
  const drawer = useEditor((s) => s.drawer);
  const hidden = useEditor((s) => s.hidden);
  const arrangement = useArrangement(useEditor((s) => workspaceOf(s.doc).id));
  const [exporting, setExporting] = useState(false);
  const panel = useStore(session.view, (s) => s.panel);
  const [height, setHeight] = useState(storedHeight);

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
    window.addEventListener("keydown", onKey);
    window.addEventListener("pagehide", settle);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pagehide", settle);
      session.settle();
    };
  }, [editor, session]);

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
      localStorage.setItem(HEIGHT_KEY, String(Math.round(height)));
    } catch {
      // A convenience only.
    }
  }, [height]);

  if (!comp) return null;
  return (
    <SessionContext.Provider value={session}>
      <div
        className="workspace comp-ws"
        data-drawer={drawer ?? undefined}
        data-hide-left={hidden.left ? "" : undefined}
        data-hide-right={hidden.right ? "" : undefined}
        data-layers={arrangement.side.left}
        data-inspector={arrangement.side.right}
        style={
          { "--comp-timeline": `${height}%`, ...areaStyle(arrangement) } as React.CSSProperties
        }
      >
        <Region name="Layers">
          <LeftPanel />
        </Region>
        <Region name="Stage">
          <div className="comp-centre">
            <div className="comp-bar">
              <InsertMenu />
              <span className="comp-title">{comp.name}</span>
              <span className="comp-meta">
                {`${comp.width} × ${comp.height} · ${comp.fps} fps`}
              </span>
              <Button variant="primary" onPress={() => setExporting(true)} aria-label="Export">
                <Download size={15} aria-hidden />
                <span className="comp-wide">Export</span>
              </Button>
            </div>
            <div className="comp-work">
              <LayerColumn />
              <Stage />
            </div>
          </div>
        </Region>
        <Region name="Inspector">
          {panel === "presets" ? <PresetPanel /> : <CompInspector />}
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
          <Timeline />
        </Region>
        {drawer ? (
          <button
            type="button"
            className="drawer-shade"
            aria-label="Close panel"
            onClick={() => editor.getState().closeDrawer()}
          />
        ) : null}
        {exporting ? <ExportDialog onClose={() => setExporting(false)} /> : null}
      </div>
    </SessionContext.Provider>
  );
}
