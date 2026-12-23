import { ArrowLeft, Download, Monitor, Redo2, Smartphone, Tablet, Undo2 } from "lucide-react";
import { useState } from "react";
import { Tooltip, TooltipTrigger } from "react-aria-components";
import { navigate } from "../app/router.ts";
import { AccountMenu } from "../features/auth/AccountMenu.tsx";
import { exportProject } from "../features/project-files.ts";
import { EditorSyncStatus } from "../features/sync/EditorSyncStatus.tsx";
import {
  type EditorMode,
  selectCanRedo,
  selectCanUndo,
  type Viewport,
} from "../store/editor-store.ts";
import { Button, IconButton, Segmented } from "../ui/primitives.tsx";
import { ThemeToggle } from "../ui/ThemeToggle.tsx";
import { editorExtensions } from "./extensions.ts";
import { InsertPicker } from "./InsertPicker.tsx";
import { useEditor, useEditorStore } from "./store-context.tsx";

const SAVE_TEXT = { saved: "Saved", saving: "Saving…", error: "Save failed" } as const;

export function TopBar() {
  const store = useEditorStore();
  const name = useEditor((s) => s.doc.meta.name);
  const projectId = useEditor((s) => s.doc.id);
  const mode = useEditor((s) => s.mode);
  const viewport = useEditor((s) => s.viewport);
  const saveState = useEditor((s) => s.saveState);
  const canUndo = useEditor(selectCanUndo);
  const canRedo = useEditor(selectCanRedo);
  const get = store.getState;
  // Screen sizes belong to responsive pages; the insert library suits pages and artboards alike.
  const inComponent = useEditor((s) => Boolean(s.componentId));
  const pageTools = useEditor((s) => !s.componentId && !s.doc.pages[s.activePageId]?.artboard);

  const [problem, setProblem] = useState<string | null>(null);
  const exportRune = async () => {
    setProblem(null);
    try {
      await get().flush();
      const { missing } = await exportProject(get().doc);
      if (missing > 0) {
        setProblem(`Exported, but ${missing} image or font file(s) are not stored on this device.`);
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Export failed.");
    }
  };

  return (
    <header className="topbar">
      <IconButton
        icon={ArrowLeft}
        label="Back to projects"
        onPress={() =>
          void get()
            .flush()
            .finally(() => navigate({ name: "home" }))
        }
      />
      <span className="project-title" title={name}>
        {name}
      </span>
      <Segmented<EditorMode>
        label="Editing mode"
        value={mode}
        onChange={(m) => get().setMode(m)}
        options={[
          { id: "guided", label: "Guided" },
          { id: "advanced", label: "Advanced" },
        ]}
      />
      {inComponent ? null : <InsertPicker />}
      <div className="spacer" />
      {pageTools ? (
        <Segmented<Viewport>
          label="Viewport"
          value={viewport}
          onChange={(v) => get().setViewport(v)}
          iconOnly
          options={[
            { id: "desktop", label: "Desktop", icon: Monitor, title: "Desktop 1440" },
            { id: "tablet", label: "Tablet", icon: Tablet, title: "Tablet 834" },
            { id: "mobile", label: "Mobile", icon: Smartphone, title: "Mobile 390" },
          ]}
        />
      ) : null}
      <div className="spacer" />
      <IconButton
        icon={Undo2}
        label="Undo"
        shortcut="Ctrl+Z"
        isDisabled={!canUndo}
        onPress={() => get().undo()}
      />
      <IconButton
        icon={Redo2}
        label="Redo"
        shortcut="Ctrl+Shift+Z"
        isDisabled={!canRedo}
        onPress={() => get().redo()}
      />
      <span className="save-state" data-state={saveState} role="status">
        <span className="save-dot" aria-hidden />
        <span className={saveState === "error" ? undefined : "sr-only"}>
          {SAVE_TEXT[saveState]}
        </span>
      </span>
      <EditorSyncStatus projectId={projectId} projectName={name} flush={() => get().flush()} />
      <IconButton icon={Download} label="Export .rune" onPress={() => void exportRune()} />
      {problem ? (
        <span className="field-error" role="alert">
          {problem}
        </span>
      ) : null}
      {editorExtensions.panels.map((p) => (
        <TooltipTrigger key={p.id} delay={400} closeDelay={0}>
          <Button variant="ghost" onPress={() => store.getState().openPanel(p.id)}>
            {p.icon ? <p.icon size={16} aria-hidden /> : null}
            <span className={p.icon ? "sr-only" : undefined}>{p.title}</span>
            {p.badge ? <p.badge /> : null}
          </Button>
          <Tooltip className="tooltip" offset={6}>
            {p.title}
          </Tooltip>
        </TooltipTrigger>
      ))}
      {editorExtensions.topBar.map(({ id, Component }) => (
        <Component key={id} />
      ))}
      <ThemeToggle />
      <AccountMenu />
    </header>
  );
}
